import crypto from 'crypto';
import type { Request, Response } from 'express';
import { assertRestaurantAccess, resolveOwnerRestaurantId } from '../auth/jwt.ts';
import { getDb } from '../db/index.ts';
import type { ApiKeyRecord, BookingSource, Reservation } from '../db/types.ts';
import { AppError, NotFoundError } from '../errors.ts';
import { wsHub } from '../realtime/wsHub.ts';
import { flushPendingOutbox } from '../services/outboxWorker.ts';
import { holdReservation, transitionReservationStatus } from '../services/reservationService.ts';
import {
  createApiKeySchema,
  inboundBookingSchema,
  parseSafe,
  publicBookSchema,
  sanitizeIdempotencyKey,
  simulateChannelSchema,
} from '../validation.ts';
import { hashApiKey, pickOpenTableForParty, toSafeApiKey } from './shared.ts';

export async function inboundBooking(req: Request, res: Response) {
  const rawKey = (req.header('X-Api-Key') || '').trim();
  if (!rawKey || !rawKey.startsWith('rbk_')) {
    throw new AppError(401, 'API_KEY_REQUIRED', 'Include a valid X-Api-Key header.');
  }

  const db = getDb();
  const incomingHash = hashApiKey(rawKey);
  const keyRecord = await db.readOnly((tx) => tx.findApiKeyByHash(incomingHash));
  if (!keyRecord || !keyRecord.isActive) {
    throw new AppError(401, 'INVALID_API_KEY', 'Channel API key is invalid or revoked.');
  }

  const storedBuf = Buffer.from(keyRecord.keyHash, 'hex');
  const incomingBuf = Buffer.from(incomingHash, 'hex');
  if (storedBuf.length !== incomingBuf.length || !crypto.timingSafeEqual(storedBuf, incomingBuf)) {
    throw new AppError(401, 'INVALID_API_KEY', 'Channel API key verification failed.');
  }

  const body = parseSafe(inboundBookingSchema, req.body);
  const idemKey = sanitizeIdempotencyKey(req.header('Idempotency-Key'));
  let preferredTableId = body.tableId;
  if (!preferredTableId && idemKey) {
    const existingIdem = await db.readOnly((tx) => tx.findIdempotencyRecord(idemKey));
    const cachedRes = (existingIdem?.responseBody as { reservation?: Reservation } | undefined)
      ?.reservation;
    if (
      cachedRes &&
      cachedRes.restaurantId === keyRecord.restaurantId &&
      cachedRes.date === body.date &&
      cachedRes.slotTime === body.slotTime &&
      cachedRes.partySize === body.partySize &&
      cachedRes.guestEmail.toLowerCase() === body.guestEmail.toLowerCase()
    ) {
      preferredTableId = cachedRes.tableId;
    }
  }

  const tableId = await pickOpenTableForParty(
    keyRecord.restaurantId,
    body.date,
    body.slotTime,
    body.partySize,
    preferredTableId
  );

  const held = await holdReservation({
    restaurantId: keyRecord.restaurantId,
    tableId,
    date: body.date,
    slotTime: body.slotTime,
    partySize: body.partySize,
    guestName: body.guestName,
    guestEmail: body.guestEmail,
    guestPhone: body.guestPhone,
    notes: body.notes,
    source: keyRecord.channelName as BookingSource,
    idempotencyKey: idemKey,
    actor: `Channel: ${keyRecord.channelName} (${keyRecord.label})`,
  });

  let finalReservation = held.reservation;
  if (body.autoConfirm && !held.replayed && held.reservation.status === 'HELD') {
    const confirmed = await transitionReservationStatus(
      held.reservation.id,
      'CONFIRMED',
      held.reservation.version,
      `Channel: ${keyRecord.channelName}`,
      'Auto-confirmed inbound partner booking',
      [keyRecord.restaurantId]
    );
    finalReservation = confirmed.reservation;
  }

  await db.runInTransaction('apikey.record_usage', async (tx) => {
    const currentKey = await tx.findApiKeyById(keyRecord.id);
    if (currentKey) {
      await tx.updateApiKey(keyRecord.id, {
        lastUsedAt: new Date().toISOString(),
        totalBookings: currentKey.totalBookings + (held.replayed ? 0 : 1),
      });
    }
  });

  await flushPendingOutbox();
  wsHub.broadcast({
    type: 'channel.booking_received',
    payload: {
      restaurantId: keyRecord.restaurantId,
      source: keyRecord.channelName,
      confirmationCode: finalReservation.confirmationCode,
      guestName: finalReservation.guestName,
    },
    timestamp: new Date().toISOString(),
  });

  res.status(held.replayed ? 200 : 201).json({
    confirmationCode: finalReservation.confirmationCode,
    reservation: finalReservation,
    source: keyRecord.channelName,
    replayed: held.replayed,
    txId: held.txId,
  });
}

export async function listChannelKeys(req: Request, res: Response) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const keys = await db.readOnly((tx) => tx.listApiKeys(restaurantId));
  res.json({
    keys: keys.map(toSafeApiKey),
    endpointPath: '/api/integrations/inbound-booking',
  });
}

export async function createChannelKey(req: Request, res: Response) {
  const body = parseSafe(createApiKeySchema, req.body);
  const db = getDb();
  const restaurantId = resolveOwnerRestaurantId(req, body.restaurantId);

  const rawSecret = `rbk_${crypto.randomBytes(24).toString('base64url')}`;
  const keyHash = hashApiKey(rawSecret);
  const keyPrefix = `${rawSecret.slice(0, 12)}…`;

  const { result: created, txId } = await db.runInTransaction('apikey.create', async (tx) => {
    const nowIso = new Date().toISOString();
    const record: ApiKeyRecord = {
      id: `key-${crypto.randomUUID().slice(0, 8)}`,
      restaurantId,
      channelName: body.channelName,
      label: body.label,
      keyPrefix,
      keyHash,
      isActive: true,
      lastUsedAt: null,
      totalBookings: 0,
      createdBy: req.user!.email,
      createdAt: nowIso,
    };
    await tx.insertApiKey(record);
    await tx.insertAuditLog({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      attempt: tx.attempt,
      action: 'CHANNEL_KEY_CREATED',
      entityType: 'Restaurant',
      entityId: restaurantId,
      actor: req.user!.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: { channelName: body.channelName, label: body.label, keyPrefix },
      metadata: {},
      createdAt: nowIso,
    });
    return record;
  });

  // Return plaintext key ONCE on creation; only SHA-256 hash is stored
  res.status(201).json({
    apiKey: toSafeApiKey(created),
    rawKey: rawSecret,
    txId,
  });
}

export async function revokeChannelKey(req: Request, res: Response) {
  const keyId = String(req.params.id);
  const db = getDb();

  const { result: revoked, txId } = await db.runInTransaction('apikey.revoke', async (tx) => {
    const existing = await tx.findApiKeyById(keyId);
    if (!existing) throw new NotFoundError('API key not found.');
    assertRestaurantAccess(req, existing.restaurantId);
    const updated = await tx.updateApiKey(keyId, { isActive: false });
    await tx.insertAuditLog({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      attempt: tx.attempt,
      action: 'CHANNEL_KEY_REVOKED',
      entityType: 'Restaurant',
      entityId: existing.restaurantId,
      actor: req.user!.email,
      isolationLevel: tx.isolationLevel,
      beforeState: { isActive: existing.isActive, keyPrefix: existing.keyPrefix },
      afterState: { isActive: false, keyPrefix: existing.keyPrefix },
      metadata: {},
      createdAt: new Date().toISOString(),
    });
    return updated;
  });

  res.json({ apiKey: toSafeApiKey(revoked), txId });
}

export async function simulateChannelBooking(req: Request, res: Response) {
  const body = parseSafe(simulateChannelSchema, req.body);
  const restaurantId = resolveOwnerRestaurantId(req, body.restaurantId);

  const tableId = await pickOpenTableForParty(
    restaurantId,
    body.date,
    body.slotTime,
    body.partySize
  );

  const held = await holdReservation({
    restaurantId,
    tableId,
    date: body.date,
    slotTime: body.slotTime,
    partySize: body.partySize,
    guestName: body.guestName,
    guestEmail: body.guestEmail,
    guestPhone: body.guestPhone,
    notes: `Received via ${body.channelName} channel`,
    source: body.channelName,
    actor: `Channel Test: ${body.channelName}`,
  });

  let finalReservation = held.reservation;
  if (body.autoConfirm && held.reservation.status === 'HELD') {
    const confirmed = await transitionReservationStatus(
      held.reservation.id,
      'CONFIRMED',
      held.reservation.version,
      `Channel: ${body.channelName}`,
      'Auto-confirmed incoming channel booking',
      [restaurantId]
    );
    finalReservation = confirmed.reservation;
  }

  await flushPendingOutbox();
  wsHub.broadcast({
    type: 'channel.booking_received',
    payload: {
      restaurantId,
      source: body.channelName,
      confirmationCode: finalReservation.confirmationCode,
      guestName: finalReservation.guestName,
    },
    timestamp: new Date().toISOString(),
  });

  res.status(201).json({
    reservation: finalReservation,
    source: body.channelName,
    txId: held.txId,
  });
}

export async function getPublicRestaurant(req: Request, res: Response) {
  const slug = String(req.params.slug);
  const date =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : new Date().toISOString().slice(0, 10);
  const partySize = Math.max(1, Math.min(20, Number(req.query.partySize || 2)));

  const db = getDb();
  const payload = await db.readOnly(async (tx) => {
    const restaurant = await tx.findRestaurantBySlug(slug);
    if (!restaurant) throw new NotFoundError('Restaurant booking page not found.');

    const tables = await tx.listTablesByRestaurant(restaurant.id);
    const locks = await tx.listSlotLocks(restaurant.id, date);
    const nowMs = Date.now();

    const slots = restaurant.openSlots.map((slotTime) => {
      const fittingOpen = tables.filter((t) => {
        if (!t.isActive) return false;
        if (partySize < t.minCapacity || partySize > t.capacity) return false;
        const locked = locks.some(
          (l) =>
            l.tableId === t.id &&
            l.slotTime === slotTime &&
            (!l.expiresAt || new Date(l.expiresAt).getTime() > nowMs)
        );
        return !locked;
      });
      return {
        slotTime,
        available: fittingOpen.length > 0,
        openTables: fittingOpen.length,
      };
    });

    // Public-safe projection only — never expose owner details, guest info, or revenue
    return {
      restaurant: {
        slug: restaurant.slug,
        name: restaurant.name,
        cuisine: restaurant.cuisine,
        neighborhood: restaurant.neighborhood,
        city: restaurant.city,
        imageUrl: restaurant.imageUrl,
        maxPartySize: restaurant.maxPartySize,
        slotDurationMinutes: restaurant.slotDurationMinutes,
      },
      date,
      partySize,
      slots,
    };
  });

  res.json(payload);
}

export async function bookPublicSlot(req: Request, res: Response) {
  const slug = String(req.params.slug);
  const body = parseSafe(publicBookSchema, req.body);
  const db = getDb();

  const restaurant = await db.readOnly((tx) => tx.findRestaurantBySlug(slug));
  if (!restaurant) throw new NotFoundError('Restaurant booking page not found.');

  const idemKey = sanitizeIdempotencyKey(req.header('Idempotency-Key'));
  const guestEmail =
    body.guestEmail && body.guestEmail.trim()
      ? body.guestEmail.trim()
      : `guest+${body.guestPhone.replace(/\D/g, '').slice(-8) || 'walk'}@bookinglink.local`;

  let preferredTableId: string | undefined;
  if (idemKey) {
    const existingIdem = await db.readOnly((tx) => tx.findIdempotencyRecord(idemKey));
    const cachedRes = (existingIdem?.responseBody as { reservation?: Reservation } | undefined)
      ?.reservation;
    if (
      cachedRes &&
      cachedRes.restaurantId === restaurant.id &&
      cachedRes.date === body.date &&
      cachedRes.slotTime === body.slotTime &&
      cachedRes.partySize === body.partySize &&
      cachedRes.guestEmail.toLowerCase() === guestEmail.toLowerCase()
    ) {
      preferredTableId = cachedRes.tableId;
    }
  }

  const tableId = await pickOpenTableForParty(
    restaurant.id,
    body.date,
    body.slotTime,
    body.partySize,
    preferredTableId
  );

  const held = await holdReservation({
    restaurantId: restaurant.id,
    tableId,
    date: body.date,
    slotTime: body.slotTime,
    partySize: body.partySize,
    guestName: body.guestName,
    guestEmail,
    guestPhone: body.guestPhone,
    notes: body.notes,
    source: 'Booking Link',
    idempotencyKey: idemKey,
    actor: 'Public Booking Link',
  });

  let finalReservation = held.reservation;
  if (!held.replayed && held.reservation.status === 'HELD') {
    const confirmed = await transitionReservationStatus(
      held.reservation.id,
      'CONFIRMED',
      held.reservation.version,
      'Public Booking Link',
      'Instant confirmation from guest booking link',
      [restaurant.id]
    );
    finalReservation = confirmed.reservation;
  }

  const table = await db.readOnly((tx) => tx.findTableById(finalReservation.tableId));
  await flushPendingOutbox();
  wsHub.broadcast({
    type: 'channel.booking_received',
    payload: {
      restaurantId: restaurant.id,
      source: 'Booking Link',
      confirmationCode: finalReservation.confirmationCode,
      guestName: finalReservation.guestName,
    },
    timestamp: new Date().toISOString(),
  });

  res.status(held.replayed ? 200 : 201).json({
    confirmationCode: finalReservation.confirmationCode,
    restaurantName: restaurant.name,
    date: finalReservation.date,
    slotTime: finalReservation.slotTime,
    partySize: finalReservation.partySize,
    guestName: finalReservation.guestName,
    tableCode: table?.code || '',
    tableZone: table?.zone || '',
    replayed: held.replayed,
  });
}
