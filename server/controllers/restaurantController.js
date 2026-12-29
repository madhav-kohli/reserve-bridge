import crypto from "crypto";
import { assertRestaurantAccess, signAuthToken, toSafeUser } from "../auth/jwt.js";
import { getDb } from "../db/index.js";
import { buildSlotBounds, buildStarterMenu } from "../db/seedData.js";
import { AppError, NotFoundError } from "../errors.js";
import { wsHub } from "../realtime/wsHub.js";
import { flushPendingOutbox } from "../services/outboxWorker.js";
import { createRestaurantSchema, parseSafe, updateRulesSchema } from "../validation.js";
import {
  DEFAULT_OPEN_SLOTS,
  IMAGE_PRESETS,
  makeConfirmationCode,
  slugifyName
} from "./shared.js";
async function getHealth(_req, res) {
  const db = getDb();
  res.json({
    status: "ok",
    engine: db.getEngineStatus(),
    wsClients: wsHub.getClientCount(),
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function listPublicRestaurants(_req, res) {
  const db = getDb();
  const restaurants = await db.readOnly((tx) => tx.listRestaurants());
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
      updatedAt: r.updatedAt
    }))
  });
}
async function listMyRestaurants(req, res) {
  const db = getDb();
  const user = await db.readOnly((tx) => tx.findUserById(req.user.sub));
  const ownedIds = user ? toSafeUser(user).restaurantIds : req.user.restaurantIds;
  const restaurants = await db.readOnly((tx) => tx.listRestaurantsByIds(ownedIds));
  res.json({ restaurants });
}
async function createRestaurant(req, res) {
  const body = parseSafe(createRestaurantSchema, req.body);
  const db = getDb();
  const { result, txId } = await db.runInTransaction("restaurant.create", async (tx) => {
    const owner = await tx.findUserById(req.user.sub);
    if (!owner) {
      throw new AppError(401, "INVALID_TOKEN", "Owner account no longer exists.");
    }
    const now = /* @__PURE__ */ new Date();
    const nowIso = now.toISOString();
    const shortId = crypto.randomUUID().slice(0, 6);
    const baseSlug = slugifyName(body.name);
    const restaurantId = `rest-${baseSlug}-${shortId}`;
    const restaurant = {
      id: restaurantId,
      ownerId: owner.id,
      slug: `${baseSlug}-${shortId}`,
      name: body.name,
      cuisine: body.cuisine,
      neighborhood: body.neighborhood,
      city: body.city,
      imageUrl: IMAGE_PRESETS[body.imagePreset],
      timezone: "Asia/Kolkata",
      slotDurationMinutes: body.slotDurationMinutes,
      holdTtlSeconds: body.holdTtlSeconds,
      maxPartySize: body.maxPartySize,
      cancellationWindowMinutes: 120,
      openSlots: DEFAULT_OPEN_SLOTS,
      updatedAt: nowIso
    };
    await tx.insertRestaurant(restaurant);
    const zoneCycle = ["Main Dining", "Window", "Counter", "Private"];
    const capacityCycle = [2, 4, 4, 6, 2, 8];
    const zoneLabels = {
      "Main Dining": "Hall Table",
      Window: "Window Booth",
      Counter: "Chef Counter",
      Private: "Private Alcove"
    };
    const createdTables = [];
    for (let i = 0; i < body.tableCount; i++) {
      const zone = zoneCycle[i % zoneCycle.length];
      const cap = Math.min(body.maxPartySize, Math.max(2, capacityCycle[i % capacityCycle.length]));
      const table = {
        id: `${restaurantId}-t${i + 1}`,
        restaurantId,
        code: `T${i + 1}`,
        label: `${zoneLabels[zone]} ${i + 1}`,
        zone,
        minCapacity: cap >= 6 ? 2 : 1,
        capacity: cap,
        isActive: true,
        version: 1,
        updatedAt: nowIso
      };
      await tx.insertTable(table);
      createdTables.push(table);
    }
    let sampleBookingsCreated = 0;
    if (body.seedSampleBookings && createdTables.length >= 2) {
      const today = nowIso.slice(0, 10);
      const samples = [
        {
          tableIdx: 0,
          slotTime: "19:00",
          status: "CONFIRMED",
          source: "Zomato",
          guestName: "Ananya Verma",
          guestEmail: "ananya.verma@example.in",
          guestPhone: "+91 98201 44512",
          notes: "Birthday dinner, window seating preferred."
        },
        {
          tableIdx: 1,
          slotTime: "20:00",
          status: "HELD",
          source: "Website",
          guestName: "Rohan Kulkarni",
          guestEmail: "rohan.k@example.in",
          guestPhone: "+91 98114 23980",
          notes: "Holding while confirming guest count."
        }
      ];
      if (createdTables.length >= 3) {
        samples.push({
          tableIdx: 2,
          slotTime: "20:30",
          status: "CONFIRMED",
          source: "Phone",
          guestName: "Meera Nair",
          guestEmail: "meera.nair@example.in",
          guestPhone: "+91 99002 77815",
          notes: "Vegetarian tasting menu requested."
        });
      }
      for (const s of samples) {
        const table = createdTables[s.tableIdx];
        if (!table) continue;
        const resId = `res-${crypto.randomUUID().slice(0, 8)}`;
        const bounds = buildSlotBounds(today, s.slotTime, restaurant.slotDurationMinutes);
        const holdExpiresAt = s.status === "HELD" ? new Date(now.getTime() + restaurant.holdTtlSeconds * 1e3).toISOString() : null;
        const partySize = Math.min(table.capacity, Math.max(table.minCapacity, 2));
        const lock = {
          id: `lock-${resId}`,
          restaurantId,
          tableId: table.id,
          date: today,
          slotTime: s.slotTime,
          reservationId: resId,
          expiresAt: holdExpiresAt,
          createdAt: nowIso
        };
        const reservation = {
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
          confirmedAt: s.status === "CONFIRMED" ? nowIso : null,
          seatedAt: null,
          completedAt: null,
          cancelledAt: null,
          txId: tx.txId,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso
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
      action: "RESTAURANT_CREATED",
      entityType: "Restaurant",
      entityId: restaurant.id,
      actor: owner.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: {
        name: restaurant.name,
        city: restaurant.city,
        tablesCreated: createdTables.length,
        sampleBookingsCreated,
        menuItemsCreated: starterMenu.length
      },
      metadata: {},
      createdAt: nowIso
    });
    return {
      restaurant,
      tablesCreated: createdTables.length,
      sampleBookingsCreated,
      safeUser: toSafeUser(updatedOwner)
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
    txId
  });
}
async function getAvailability(req, res) {
  const restaurantId = String(req.params.restaurantId);
  assertRestaurantAccess(req, restaurantId);
  const db = getDb();
  const date = String(req.query.date || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
  const payload = await db.readOnly(async (tx) => {
    const restaurant = await tx.findRestaurantById(restaurantId);
    if (!restaurant) throw new NotFoundError("Restaurant not found.");
    const tables = await tx.listTablesByRestaurant(restaurantId);
    const locks = await tx.listSlotLocks(restaurantId, date);
    const reservations = await tx.listReservations({ restaurantId, date });
    const activeResMap = new Map(reservations.map((r) => [r.id, r]));
    const slotMatrix = tables.map((table) => ({
      table,
      slots: restaurant.openSlots.map((slotTime) => {
        const lock = locks.find((l) => l.tableId === table.id && l.slotTime === slotTime);
        const reservation = lock ? activeResMap.get(lock.reservationId) || null : null;
        const isExpiredHold = lock?.expiresAt ? new Date(lock.expiresAt).getTime() <= Date.now() : false;
        return {
          slotTime,
          state: !lock || isExpiredHold ? "AVAILABLE" : reservation?.status || "HELD",
          lockId: lock && !isExpiredHold ? lock.id : null,
          expiresAt: lock && !isExpiredHold ? lock.expiresAt : null,
          reservation: reservation && !isExpiredHold ? reservation : null
        };
      })
    }));
    return { restaurant, date, tables, slotMatrix };
  });
  res.json(payload);
}
async function updateRules(req, res) {
  const restaurantId = String(req.params.restaurantId);
  assertRestaurantAccess(req, restaurantId);
  const data = parseSafe(updateRulesSchema, req.body);
  const db = getDb();
  const { result: restaurant, txId } = await db.runInTransaction(
    "restaurant.rules_update",
    async (tx) => {
      const existing = await tx.findRestaurantById(restaurantId);
      if (!existing) throw new NotFoundError("Restaurant not found.");
      const updated = await tx.updateRestaurant(restaurantId, data);
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      await tx.insertOutboxEvent({
        id: `out-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        eventType: "restaurant.rules_updated",
        aggregateType: "Restaurant",
        aggregateId: updated.id,
        payload: { restaurantId: updated.id, ...data },
        status: "PENDING",
        attempts: 0,
        lastError: null,
        createdAt: nowIso,
        publishedAt: null
      });
      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: "SETTINGS_UPDATED",
        entityType: "Restaurant",
        entityId: updated.id,
        actor: req.user.email,
        isolationLevel: tx.isolationLevel,
        beforeState: {
          holdTtlSeconds: existing.holdTtlSeconds,
          maxPartySize: existing.maxPartySize,
          cancellationWindowMinutes: existing.cancellationWindowMinutes,
          slotDurationMinutes: existing.slotDurationMinutes
        },
        afterState: data,
        metadata: {},
        createdAt: nowIso
      });
      return updated;
    }
  );
  await flushPendingOutbox();
  res.json({ restaurant, txId });
}
export {
  createRestaurant,
  getAvailability,
  getHealth,
  listMyRestaurants,
  listPublicRestaurants,
  updateRules
};
