import crypto from 'crypto';
import type { Request, Response } from 'express';
import { assertRestaurantAccess, signAuthToken, toSafeUser } from '../auth/jwt.ts';
import { getDb } from '../db/index.ts';
import { buildSlotBounds, buildStarterMenu } from '../db/seedData.ts';
import type {
  BookingSource,
  Reservation,
  ReservationStatus,
  Restaurant,
  SlotLock,
  TableEntity,
  TableZone,
} from '../db/types.ts';
import { AppError, NotFoundError } from '../errors.ts';
import { wsHub } from '../realtime/wsHub.ts';
import { flushPendingOutbox } from '../services/outboxWorker.ts';
import { createRestaurantSchema, parseSafe, updateRulesSchema } from '../validation.ts';
import {
  DEFAULT_OPEN_SLOTS,
  IMAGE_PRESETS,
  makeConfirmationCode,
  slugifyName,
} from './shared.ts';

export async function getHealth(_req: Request, res: Response) {
  const db = getDb();
  res.json({
    status: 'ok',
    engine: db.getEngineStatus(),
    wsClients: wsHub.getClientCount(),
    timestamp: new Date().toISOString(),
  });
}

export async function listPublicRestaurants(_req: Request, res: Response) {
  const db = getDb();
  const restaurants = await db.readOnly((tx) => tx.listRestaurants());
  // Minimal directory so owners can select their restaurant during sign-up
  res.json({
    restaurants: restaurants.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      cuisine: r.cuisine,
      neighborhood: r.neighborhood,
      city: r.city,
      imageUrl: r.imageUrl,
      timezone: r.timezone,
      slotDurationMinutes: r.slotDurationMinutes,
      holdTtlSeconds: r.holdTtlSeconds,
      maxPartySize: r.maxPartySize,
      cancellationWindowMinutes: r.cancellationWindowMinutes,
      openSlots: r.openSlots,
      updatedAt: r.updatedAt,
    })),
  });
}

export async function listMyRestaurants(req: Request, res: Response) {
  const db = getDb();
  const user = await db.readOnly((tx) => tx.findUserById(req.user!.sub));
  const ownedIds = user ? toSafeUser(user).restaurantIds : req.user!.restaurantIds;
  const restaurants = await db.readOnly((tx) => tx.listRestaurantsByIds(ownedIds));
  res.json({ restaurants });
}

export async function createRestaurant(req: Request, res: Response) {
  const body = parseSafe(createRestaurantSchema, req.body);
  const db = getDb();

  const { result, txId } = await db.runInTransaction('restaurant.create', async (tx) => {
    const owner = await tx.findUserById(req.user!.sub);
    if (!owner) {
      throw new AppError(401, 'INVALID_TOKEN', 'Owner account no longer exists.');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const shortId = crypto.randomUUID().slice(0, 6);
    const baseSlug = slugifyName(body.name);
    const restaurantId = `rest-${baseSlug}-${shortId}`;

    const restaurant: Restaurant = {
      id: restaurantId,
      ownerId: owner.id,
      slug: `${baseSlug}-${shortId}`,
      name: body.name,
      cuisine: body.cuisine,
      neighborhood: body.neighborhood,
      city: body.city,
      imageUrl: IMAGE_PRESETS[body.imagePreset],
      timezone: 'Asia/Kolkata',
      slotDurationMinutes: body.slotDurationMinutes,
      holdTtlSeconds: body.holdTtlSeconds,
      maxPartySize: body.maxPartySize,
      cancellationWindowMinutes: 120,
      openSlots: DEFAULT_OPEN_SLOTS,
      updatedAt: nowIso,
    };
    await tx.insertRestaurant(restaurant);

    const zoneCycle: TableZone[] = ['Main Dining', 'Window', 'Counter', 'Private'];
    const capacityCycle = [2, 4, 4, 6, 2, 8];
    const zoneLabels: Record<TableZone, string> = {
      'Main Dining': 'Hall Table',
      Window: 'Window Booth',
      Counter: 'Chef Counter',
      Private: 'Private Alcove',
    };

    const createdTables: TableEntity[] = [];
    for (let i = 0; i < body.tableCount; i++) {
      const zone = zoneCycle[i % zoneCycle.length];
      const cap = Math.min(body.maxPartySize, Math.max(2, capacityCycle[i % capacityCycle.length]));
      const table: TableEntity = {
        id: `${restaurantId}-t${i + 1}`,
        restaurantId,
        code: `T${i + 1}`,
        label: `${zoneLabels[zone]} ${i + 1}`,
        zone,
        minCapacity: cap >= 6 ? 2 : 1,
        capacity: cap,
        isActive: true,
        version: 1,
        updatedAt: nowIso,
      };
      await tx.insertTable(table);
      createdTables.push(table);
    }

    let sampleBookingsCreated = 0;
    if (body.seedSampleBookings && createdTables.length >= 2) {
      const today = nowIso.slice(0, 10);
      const samples: Array<{
        tableIdx: number;
        slotTime: string;
        status: ReservationStatus;
        source: BookingSource;
        guestName: string;
        guestEmail: string;
        guestPhone: string;
        notes: string;
      }> = [
        {
          tableIdx: 0,
          slotTime: '19:00',
          status: 'CONFIRMED',
          source: 'Zomato',
          guestName: 'Ananya Verma',
          guestEmail: 'ananya.verma@example.in',
          guestPhone: '+91 98201 44512',
          notes: 'Birthday dinner, window seating preferred.',
        },
        {
          tableIdx: 1,
          slotTime: '20:00',
          status: 'HELD',
          source: 'Website',
          guestName: 'Rohan Kulkarni',
          guestEmail: 'rohan.k@example.in',
          guestPhone: '+91 98114 23980',
          notes: 'Holding while confirming guest count.',
        },
      ];

      if (createdTables.length >= 3) {
        samples.push({
          tableIdx: 2,
          slotTime: '20:30',
          status: 'CONFIRMED',
          source: 'Phone',
          guestName: 'Meera Nair',
          guestEmail: 'meera.nair@example.in',
          guestPhone: '+91 99002 77815',
          notes: 'Vegetarian tasting menu requested.',
        });
      }

      for (const s of samples) {
        const table = createdTables[s.tableIdx];
        if (!table) continue;
        const resId = `res-${crypto.randomUUID().slice(0, 8)}`;
        const bounds = buildSlotBounds(today, s.slotTime, restaurant.slotDurationMinutes);
        const holdExpiresAt =
          s.status === 'HELD'
            ? new Date(now.getTime() + restaurant.holdTtlSeconds * 1000).toISOString()
            : null;
        const partySize = Math.min(table.capacity, Math.max(table.minCapacity, 2));

        const lock: SlotLock = {
          id: `lock-${resId}`,
          restaurantId,
          tableId: table.id,
          date: today,
          slotTime: s.slotTime,
          reservationId: resId,
          expiresAt: holdExpiresAt,
          createdAt: nowIso,
        };
        const reservation: Reservation = {
          id: resId,
          confirmationCode: makeConfirmationCode(),
          restaurantId,
          tableId: table.id,
          guestName: s.guestName,
          guestEmail: s.guestEmail,
          guestPhone: s.guestPhone,
          partySize,
          date: today,
          slotTime: s.slotTime,
          slotStart: bounds.slotStart,
          slotEnd: bounds.slotEnd,
          status: s.status,
          source: s.source,
          notes: s.notes,
          idempotencyKey: `seed-${resId}`,
          holdExpiresAt,
          confirmedAt: s.status === 'CONFIRMED' ? nowIso : null,
          seatedAt: null,
          completedAt: null,
          cancelledAt: null,
          txId: tx.txId,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await tx.insertSlotLock(lock);
        await tx.insertReservation(reservation);
        sampleBookingsCreated += 1;
      }
    }

    const starterMenu = buildStarterMenu(restaurant.id);
    for (const item of starterMenu) {
      await tx.insertMenuItem(item);
    }

    const updatedOwner = await tx.addRestaurantToUser(owner.id, restaurant.id);
    await tx.insertAuditLog({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      attempt: tx.attempt,
      action: 'RESTAURANT_CREATED',
      entityType: 'Restaurant',
      entityId: restaurant.id,
      actor: owner.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: {
        name: restaurant.name,
        city: restaurant.city,
        tablesCreated: createdTables.length,
        sampleBookingsCreated,
        menuItemsCreated: starterMenu.length,
      },
      metadata: {},
      createdAt: nowIso,
    });

    return {
      restaurant,
      tablesCreated: createdTables.length,
      sampleBookingsCreated,
      safeUser: toSafeUser(updatedOwner),
    };
  });

  const { token, expiresIn } = signAuthToken(result.safeUser);
  res.status(201).json({
    restaurant: result.restaurant,
    tablesCreated: result.tablesCreated,
    sampleBookingsCreated: result.sampleBookingsCreated,
    user: result.safeUser,
    token,
    expiresIn,
    txId,
  });
}

export async function getAvailability(req: Request, res: Response) {
  const restaurantId = String(req.params.restaurantId);
  assertRestaurantAccess(req, restaurantId);

  const db = getDb();
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));

  const payload = await db.readOnly(async (tx) => {
    const restaurant = await tx.findRestaurantById(restaurantId);
    if (!restaurant) throw new NotFoundError('Restaurant not found.');
    const tables = await tx.listTablesByRestaurant(restaurantId);
    const locks = await tx.listSlotLocks(restaurantId, date);
    const reservations = await tx.listReservations({ restaurantId, date });
    const activeResMap = new Map(reservations.map((r) => [r.id, r]));

    const slotMatrix = tables.map((table) => ({
      table,
      slots: restaurant.openSlots.map((slotTime) => {
        const lock = locks.find((l) => l.tableId === table.id && l.slotTime === slotTime);
        const reservation = lock ? activeResMap.get(lock.reservationId) || null : null;
        const isExpiredHold =
          lock?.expiresAt ? new Date(lock.expiresAt).getTime() <= Date.now() : false;

        return {
          slotTime,
          state: !lock || isExpiredHold ? 'AVAILABLE' : reservation?.status || 'HELD',
          lockId: lock && !isExpiredHold ? lock.id : null,
          expiresAt: lock && !isExpiredHold ? lock.expiresAt : null,
          reservation: reservation && !isExpiredHold ? reservation : null,
        };
      }),
    }));

    return { restaurant, date, tables, slotMatrix };
  });

  res.json(payload);
}

export async function updateRules(req: Request, res: Response) {
  const restaurantId = String(req.params.restaurantId);
  assertRestaurantAccess(req, restaurantId);

  const data = parseSafe(updateRulesSchema, req.body);
  const db = getDb();

  const { result: restaurant, txId } = await db.runInTransaction(
    'restaurant.rules_update',
    async (tx) => {
      const existing = await tx.findRestaurantById(restaurantId);
      if (!existing) throw new NotFoundError('Restaurant not found.');
      const updated = await tx.updateRestaurant(restaurantId, data);
      const nowIso = new Date().toISOString();

      await tx.insertOutboxEvent({
        id: `out-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        eventType: 'restaurant.rules_updated',
        aggregateType: 'Restaurant',
        aggregateId: updated.id,
        payload: { restaurantId: updated.id, ...data },
        status: 'PENDING',
        attempts: 0,
        lastError: null,
        createdAt: nowIso,
        publishedAt: null,
      });

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: 'SETTINGS_UPDATED',
        entityType: 'Restaurant',
        entityId: updated.id,
        actor: req.user!.email,
        isolationLevel: tx.isolationLevel,
        beforeState: {
          holdTtlSeconds: existing.holdTtlSeconds,
          maxPartySize: existing.maxPartySize,
          cancellationWindowMinutes: existing.cancellationWindowMinutes,
          slotDurationMinutes: existing.slotDurationMinutes,
        },
        afterState: data,
        metadata: {},
        createdAt: nowIso,
      });

      return updated;
    }
  );

  await flushPendingOutbox();
  res.json({ restaurant, txId });
}
