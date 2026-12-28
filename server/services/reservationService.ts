import crypto from 'crypto';
import { CONFIG } from '../config.ts';
import { getDb } from '../db/index.ts';
import { buildSlotBounds } from '../db/seedData.ts';
import type {
  BookingSource,
  OutboxEvent,
  Reservation,
  ReservationStatus,
  SlotLock,
  WaitlistEntry,
} from '../db/types.ts';
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors.ts';

function generateConfirmationCode(): string {
  const num = crypto.randomInt(1000, 9999);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const c1 = chars[crypto.randomInt(0, chars.length)];
  const c2 = chars[crypto.randomInt(0, chars.length)];
  return `RB-${c1}${c2}${num}`;
}

function hashPayload(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(
    Object.keys(payload)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = payload[key];
        return acc;
      }, {})
  );
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

const VALID_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  HELD: ['CONFIRMED', 'CANCELLED', 'EXPIRED'],
  CONFIRMED: ['SEATED', 'CANCELLED'],
  SEATED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export interface HoldInput {
  restaurantId: string;
  tableId: string;
  date: string;
  slotTime: string;
  partySize: number;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  notes?: string;
  source?: BookingSource;
  idempotencyKey?: string;
  simulateTransientFault?: boolean;
  actor?: string;
}

export interface HoldResult {
  reservation: Reservation;
  slotLock: SlotLock;
  replayed: boolean;
  txId: string;
  attempts: number;
  durationMs: number;
  reclaimedExpiredHoldId?: string;
}

export async function holdReservation(input: HoldInput): Promise<HoldResult> {
  const db = getDb();
  const idempotencyKey = input.idempotencyKey || `auto-${crypto.randomUUID()}`;
  const requestHash = hashPayload({
    restaurantId: input.restaurantId,
    tableId: input.tableId,
    date: input.date,
    slotTime: input.slotTime,
    partySize: input.partySize,
    guestEmail: input.guestEmail.toLowerCase(),
  });

  const lockKey = `slot:${input.tableId}:${input.date}:${input.slotTime}`;
  const idemLockKey = `idem:${idempotencyKey}`;

  const txOutcome = await db.runInTransaction(
    'reservation.hold',
    async (tx) => {
      // 1. Idempotency check inside the transaction boundary
      const existingIdem = await tx.findIdempotencyRecord(idempotencyKey);
      if (existingIdem) {
        if (existingIdem.requestHash !== requestHash) {
          throw new ConflictError(
            'Idempotency key was already used with a different reservation payload.',
            'IDEMPOTENCY_PAYLOAD_MISMATCH',
            { idempotencyKey }
          );
        }
        const body = existingIdem.responseBody as {
          reservation: Reservation;
          slotLock: SlotLock;
        };
        return {
          reservation: body.reservation,
          slotLock: body.slotLock,
          replayed: true,
        };
      }

      // 2. Domain consistency checks
      const restaurant = await tx.findRestaurantById(input.restaurantId);
      if (!restaurant) throw new NotFoundError('Restaurant not found.');

      const table = await tx.findTableById(input.tableId);
      if (!table || table.restaurantId !== restaurant.id) {
        throw new NotFoundError('Table not found for this restaurant.');
      }
      if (!table.isActive) {
        throw new ConflictError(`Table ${table.code} is currently out of service.`, 'TABLE_INACTIVE');
      }
      if (input.partySize > restaurant.maxPartySize) {
        throw new ValidationError(
          `Party size ${input.partySize} exceeds restaurant limit of ${restaurant.maxPartySize}.`
        );
      }
      if (input.partySize < table.minCapacity || input.partySize > table.capacity) {
        throw new ValidationError(
          `Table ${table.code} seats ${table.minCapacity}–${table.capacity} guests (requested ${input.partySize}).`
        );
      }
      if (!restaurant.openSlots.includes(input.slotTime)) {
        throw new ValidationError(`Time slot ${input.slotTime} is outside service hours.`);
      }

      // 3. Check existing slot lock — atomically reclaim expired HELD lock if TTL elapsed
      let reclaimedExpiredHoldId: string | undefined;
      const existingLock = await tx.findSlotLock(table.id, input.date, input.slotTime);
      const now = new Date();
      const nowIso = now.toISOString();

      if (existingLock) {
        if (existingLock.expiresAt && new Date(existingLock.expiresAt).getTime() <= now.getTime()) {
          const staleRes = await tx.findReservationById(existingLock.reservationId);
          if (staleRes && staleRes.status === 'HELD') {
            await tx.updateReservationWithOCC(staleRes.id, staleRes.version, {
              status: 'EXPIRED',
              holdExpiresAt: null,
            });
            await tx.insertAuditLog({
              id: `aud-${crypto.randomUUID().slice(0, 8)}`,
              txId: tx.txId,
              attempt: tx.attempt,
              action: 'HOLD_EXPIRED_RECLAIMED',
              entityType: 'Reservation',
              entityId: staleRes.id,
              actor: 'ACID Lock Sweeper',
              isolationLevel: tx.isolationLevel,
              beforeState: { status: 'HELD', version: staleRes.version },
              afterState: { status: 'EXPIRED', version: staleRes.version + 1 },
              metadata: { reclaimedByTxId: tx.txId },
              createdAt: nowIso,
            });
            reclaimedExpiredHoldId = staleRes.id;
          }
          await tx.deleteSlotLockByReservation(existingLock.reservationId);
        } else {
          throw new ConflictError(
            `Table ${table.code} at ${input.slotTime} on ${input.date} is already reserved or held.`,
            'SLOT_ALREADY_LOCKED',
            {
              tableCode: table.code,
              date: input.date,
              slotTime: input.slotTime,
              existingReservationId: existingLock.reservationId,
              expiresAt: existingLock.expiresAt,
            }
          );
        }
      }

      // 4. Create Reservation + SlotLock + Increment Table version
      const bounds = buildSlotBounds(input.date, input.slotTime, restaurant.slotDurationMinutes);
      const holdExpiresAt = new Date(now.getTime() + restaurant.holdTtlSeconds * 1000).toISOString();
      const reservationId = `res-${crypto.randomUUID().slice(0, 8)}`;

      const reservation: Reservation = {
        id: reservationId,
        confirmationCode: generateConfirmationCode(),
        restaurantId: restaurant.id,
        tableId: table.id,
        guestName: input.guestName,
        guestEmail: input.guestEmail,
        guestPhone: input.guestPhone,
        partySize: input.partySize,
        date: input.date,
        slotTime: input.slotTime,
        slotStart: bounds.slotStart,
        slotEnd: bounds.slotEnd,
        status: 'HELD',
        source: input.source || 'Phone',
        notes: input.notes || '',
        idempotencyKey,
        holdExpiresAt,
        confirmedAt: null,
        seatedAt: null,
        completedAt: null,
        cancelledAt: null,
        txId: tx.txId,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const slotLock: SlotLock = {
        id: `lock-${reservationId}`,
        restaurantId: restaurant.id,
        tableId: table.id,
        date: input.date,
        slotTime: input.slotTime,
        reservationId,
        expiresAt: holdExpiresAt,
        createdAt: nowIso,
      };

      await tx.insertSlotLock(slotLock);
      await tx.insertReservation(reservation);
      await tx.incrementTableVersion(table.id, table.version);

      // 5. Write Idempotency record, Outbox event, and AuditLog atomically
      await tx.insertIdempotencyRecord({
        key: idempotencyKey,
        requestHash,
        endpoint: 'POST /api/reservations/hold',
        responseStatus: 201,
        responseBody: { reservation, slotLock },
        createdAt: nowIso,
        expiresAt: new Date(now.getTime() + CONFIG.IDEMPOTENCY_TTL_SECONDS * 1000).toISOString(),
      });

      const outbox: OutboxEvent = {
        id: `out-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        eventType: 'reservation.held',
        aggregateType: 'Reservation',
        aggregateId: reservation.id,
        payload: {
          reservationId: reservation.id,
          confirmationCode: reservation.confirmationCode,
          restaurantId: restaurant.id,
          tableId: table.id,
          tableCode: table.code,
          date: reservation.date,
          slotTime: reservation.slotTime,
          partySize: reservation.partySize,
          source: reservation.source,
          holdExpiresAt,
        },
        status: 'PENDING',
        attempts: 0,
        lastError: null,
        createdAt: nowIso,
        publishedAt: null,
      };
      await tx.insertOutboxEvent(outbox);

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: 'RESERVATION_HELD',
        entityType: 'Reservation',
        entityId: reservation.id,
        actor: input.actor || 'Booking API',
        isolationLevel: tx.isolationLevel,
        beforeState: null,
        afterState: {
          status: 'HELD',
          version: 1,
          tableCode: table.code,
          slotTime: reservation.slotTime,
          date: reservation.date,
          partySize: reservation.partySize,
        },
        metadata: {
          confirmationCode: reservation.confirmationCode,
          idempotencyKey,
          holdTtlSeconds: restaurant.holdTtlSeconds,
          reclaimedExpiredHoldId: reclaimedExpiredHoldId || null,
        },
        createdAt: nowIso,
      });

      return { reservation, slotLock, replayed: false, reclaimedExpiredHoldId };
    },
    {
      simulateTransientOnce: input.simulateTransientFault,
      lockKeys: [lockKey, idemLockKey],
    }
  );

  return {
    ...txOutcome.result,
    txId: txOutcome.txId,
    attempts: txOutcome.attempts,
    durationMs: txOutcome.durationMs,
  };
}

export async function transitionReservationStatus(
  reservationId: string,
  targetStatus: ReservationStatus,
  expectedVersion: number,
  actor = 'Host Desk',
  reason = '',
  ownerRestaurantIds?: string[]
) {
  const db = getDb();

  const txOutcome = await db.runInTransaction(
    `reservation.${targetStatus.toLowerCase()}`,
    async (tx) => {
      const current = await tx.findReservationById(reservationId);
      if (!current) throw new NotFoundError(`Reservation ${reservationId} not found.`);
      if (ownerRestaurantIds && !ownerRestaurantIds.includes(current.restaurantId)) {
        throw new AppError(
          403,
          'RESTAURANT_ACCESS_DENIED',
          'Your account can only manage bookings for its own restaurants.'
        );
      }

      const allowed = VALID_TRANSITIONS[current.status];
      if (!allowed.includes(targetStatus)) {
        throw new ConflictError(
          `Cannot transition ${current.confirmationCode} from ${current.status} to ${targetStatus}.`,
          'INVALID_STATE_TRANSITION',
          { from: current.status, to: targetStatus, allowed }
        );
      }

      const now = new Date();
      const nowIso = now.toISOString();

      // Prevent confirming an expired hold
      if (
        targetStatus === 'CONFIRMED' &&
        current.holdExpiresAt &&
        new Date(current.holdExpiresAt).getTime() <= now.getTime()
      ) {
        throw new ConflictError(
          `Hold for ${current.confirmationCode} has already expired.`,
          'HOLD_EXPIRED'
        );
      }

      const patch: Partial<Reservation> = {
        status: targetStatus,
        txId: tx.txId,
      };

      if (targetStatus === 'CONFIRMED') {
        patch.confirmedAt = nowIso;
        patch.holdExpiresAt = null;
      } else if (targetStatus === 'SEATED') {
        patch.seatedAt = nowIso;
      } else if (targetStatus === 'COMPLETED') {
        patch.completedAt = nowIso;
      } else if (targetStatus === 'CANCELLED') {
        patch.cancelledAt = nowIso;
        patch.holdExpiresAt = null;
      } else if (targetStatus === 'EXPIRED') {
        patch.holdExpiresAt = null;
      }

      const updated = await tx.updateReservationWithOCC(current.id, expectedVersion, patch);

      // Update or release the physical SlotLock atomically inside the same transaction
      if (targetStatus === 'CONFIRMED') {
        const lock = await tx.findSlotLock(current.tableId, current.date, current.slotTime);
        if (lock) {
          await tx.updateSlotLock(lock.id, { expiresAt: null });
        }
      } else if (targetStatus === 'CANCELLED' || targetStatus === 'EXPIRED') {
        await tx.deleteSlotLockByReservation(current.id);
      }

      const eventMap: Partial<Record<ReservationStatus, OutboxEvent['eventType']>> = {
        CONFIRMED: 'reservation.confirmed',
        SEATED: 'reservation.seated',
        COMPLETED: 'reservation.completed',
        CANCELLED: 'reservation.cancelled',
        EXPIRED: 'reservation.expired',
      };

      const eventType = eventMap[targetStatus];
      if (eventType) {
        await tx.insertOutboxEvent({
          id: `out-${crypto.randomUUID().slice(0, 8)}`,
          txId: tx.txId,
          eventType,
          aggregateType: 'Reservation',
          aggregateId: updated.id,
          payload: {
            reservationId: updated.id,
            confirmationCode: updated.confirmationCode,
            restaurantId: updated.restaurantId,
            tableId: updated.tableId,
            status: updated.status,
            version: updated.version,
          },
          status: 'PENDING',
          attempts: 0,
          lastError: null,
          createdAt: nowIso,
          publishedAt: null,
        });
      }

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: `RESERVATION_${targetStatus}`,
        entityType: 'Reservation',
        entityId: updated.id,
        actor,
        isolationLevel: tx.isolationLevel,
        beforeState: { status: current.status, version: current.version },
        afterState: { status: updated.status, version: updated.version },
        metadata: {
          confirmationCode: updated.confirmationCode,
          reason: reason || null,
          slotLockReleased: targetStatus === 'CANCELLED' || targetStatus === 'EXPIRED',
        },
        createdAt: nowIso,
      });

      return updated;
    },
    { lockKeys: [`res:${reservationId}`] }
  );

  return {
    reservation: txOutcome.result,
    txId: txOutcome.txId,
    attempts: txOutcome.attempts,
    durationMs: txOutcome.durationMs,
  };
}

export async function rescheduleReservation(
  reservationId: string,
  expectedVersion: number,
  targetTableId: string,
  targetDate: string,
  targetSlotTime: string,
  actor = 'Host Desk',
  ownerRestaurantIds?: string[]
) {
  const db = getDb();

  // Deadlock-free sorted lock keys across source and target slot
  const txOutcome = await db.runInTransaction(
    'reservation.reschedule',
    async (tx) => {
      const current = await tx.findReservationById(reservationId);
      if (!current) throw new NotFoundError('Reservation not found.');
      if (ownerRestaurantIds && !ownerRestaurantIds.includes(current.restaurantId)) {
        throw new AppError(
          403,
          'RESTAURANT_ACCESS_DENIED',
          'Your account can only reschedule bookings for its own restaurants.'
        );
      }
      if (current.status !== 'HELD' && current.status !== 'CONFIRMED') {
        throw new ConflictError(
          `Only HELD or CONFIRMED reservations can be moved (current: ${current.status}).`
        );
      }

      const restaurant = await tx.findRestaurantById(current.restaurantId);
      if (!restaurant) throw new NotFoundError('Restaurant not found.');
      const targetTable = await tx.findTableById(targetTableId);
      if (!targetTable || targetTable.restaurantId !== restaurant.id) {
        throw new NotFoundError('Target table not found.');
      }
      if (current.partySize < targetTable.minCapacity || current.partySize > targetTable.capacity) {
        throw new ValidationError(
          `Party of ${current.partySize} does not fit Table ${targetTable.code} (${targetTable.minCapacity}–${targetTable.capacity}).`
        );
      }
      if (!restaurant.openSlots.includes(targetSlotTime)) {
        throw new ValidationError(`Slot ${targetSlotTime} is not open for service.`);
      }

      // Release old lock & acquire new lock atomically — if new lock fails, entire tx rolls back!
      await tx.deleteSlotLockByReservation(current.id);
      const nowIso = new Date().toISOString();
      const newLock: SlotLock = {
        id: `lock-${crypto.randomUUID().slice(0, 8)}`,
        restaurantId: restaurant.id,
        tableId: targetTable.id,
        date: targetDate,
        slotTime: targetSlotTime,
        reservationId: current.id,
        expiresAt: current.status === 'HELD' ? current.holdExpiresAt : null,
        createdAt: nowIso,
      };
      await tx.insertSlotLock(newLock);

      const bounds = buildSlotBounds(targetDate, targetSlotTime, restaurant.slotDurationMinutes);
      const updated = await tx.updateReservationWithOCC(current.id, expectedVersion, {
        tableId: targetTable.id,
        date: targetDate,
        slotTime: targetSlotTime,
        slotStart: bounds.slotStart,
        slotEnd: bounds.slotEnd,
        txId: tx.txId,
      });

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: 'RESERVATION_RESCHEDULED',
        entityType: 'Reservation',
        entityId: updated.id,
        actor,
        isolationLevel: tx.isolationLevel,
        beforeState: {
          tableId: current.tableId,
          date: current.date,
          slotTime: current.slotTime,
          version: current.version,
        },
        afterState: {
          tableId: updated.tableId,
          date: updated.date,
          slotTime: updated.slotTime,
          version: updated.version,
        },
        metadata: { confirmationCode: updated.confirmationCode },
        createdAt: nowIso,
      });

      return updated;
    },
    { lockKeys: [`res:${reservationId}`, `slot:${targetTableId}:${targetDate}:${targetSlotTime}`] }
  );

  return {
    reservation: txOutcome.result,
    txId: txOutcome.txId,
    attempts: txOutcome.attempts,
    durationMs: txOutcome.durationMs,
  };
}

export async function expireStaleHolds(actor = 'TTL Sweeper'): Promise<{ expiredCount: number; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction('holds.sweep_expired', async (tx) => {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const heldList = await tx.listReservations({ status: 'HELD' });
    let expiredCount = 0;

    for (const res of heldList) {
      if (!res.holdExpiresAt) continue;
      if (new Date(res.holdExpiresAt).getTime() <= nowMs) {
        await tx.updateReservationWithOCC(res.id, res.version, {
          status: 'EXPIRED',
          holdExpiresAt: null,
          txId: tx.txId,
        });
        await tx.deleteSlotLockByReservation(res.id);
        await tx.insertOutboxEvent({
          id: `out-${crypto.randomUUID().slice(0, 8)}`,
          txId: tx.txId,
          eventType: 'reservation.expired',
          aggregateType: 'Reservation',
          aggregateId: res.id,
          payload: {
            reservationId: res.id,
            confirmationCode: res.confirmationCode,
            restaurantId: res.restaurantId,
            tableId: res.tableId,
          },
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
          action: 'HOLD_TTL_EXPIRED',
          entityType: 'Reservation',
          entityId: res.id,
          actor,
          isolationLevel: tx.isolationLevel,
          beforeState: { status: 'HELD', version: res.version },
          afterState: { status: 'EXPIRED', version: res.version + 1 },
          metadata: { expiredAt: nowIso },
          createdAt: nowIso,
        });
        expiredCount += 1;
      }
    }

    await tx.deleteExpiredIdempotency(nowIso);
    return expiredCount;
  });

  return { expiredCount: txOutcome.result, txId: txOutcome.txId };
}

export async function promoteWaitlistEntry(
  waitlistId: string,
  tableId: string,
  slotTime: string,
  ownerRestaurantIds?: string[]
): Promise<{ entry: WaitlistEntry; reservation: Reservation; txId: string }> {
  const db = getDb();

  const txOutcome = await db.runInTransaction(
    'waitlist.promote',
    async (tx) => {
      const entry = await tx.findWaitlistById(waitlistId);
      if (!entry) throw new NotFoundError('Waitlist entry not found.');
      if (ownerRestaurantIds && !ownerRestaurantIds.includes(entry.restaurantId)) {
        throw new AppError(
          403,
          'RESTAURANT_ACCESS_DENIED',
          'Your account can only manage the waitlist for its own restaurants.'
        );
      }
      if (entry.status !== 'WAITING') {
        throw new ConflictError(`Waitlist entry is already ${entry.status}.`);
      }

      const restaurant = await tx.findRestaurantById(entry.restaurantId);
      if (!restaurant) throw new NotFoundError('Restaurant not found.');
      const table = await tx.findTableById(tableId);
      if (!table || table.restaurantId !== restaurant.id) {
        throw new NotFoundError('Table not found.');
      }
      if (entry.partySize < table.minCapacity || entry.partySize > table.capacity) {
        throw new ValidationError(
          `Waitlist party of ${entry.partySize} does not fit Table ${table.code} (${table.minCapacity}–${table.capacity}).`
        );
      }

      const nowIso = new Date().toISOString();
      const reservationId = `res-${crypto.randomUUID().slice(0, 8)}`;
      const bounds = buildSlotBounds(entry.date, slotTime, restaurant.slotDurationMinutes);

      const lock: SlotLock = {
        id: `lock-${reservationId}`,
        restaurantId: restaurant.id,
        tableId: table.id,
        date: entry.date,
        slotTime,
        reservationId,
        expiresAt: null,
        createdAt: nowIso,
      };
      await tx.insertSlotLock(lock);

      const reservation: Reservation = {
        id: reservationId,
        confirmationCode: generateConfirmationCode(),
        restaurantId: restaurant.id,
        tableId: table.id,
        guestName: entry.guestName,
        guestEmail: entry.guestEmail,
        guestPhone: entry.guestPhone,
        partySize: entry.partySize,
        date: entry.date,
        slotTime,
        slotStart: bounds.slotStart,
        slotEnd: bounds.slotEnd,
        status: 'CONFIRMED',
        source: 'Phone',
        notes: entry.notes || 'Promoted from priority waitlist.',
        idempotencyKey: `wl-promote-${waitlistId}`,
        holdExpiresAt: null,
        confirmedAt: nowIso,
        seatedAt: null,
        completedAt: null,
        cancelledAt: null,
        txId: tx.txId,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await tx.insertReservation(reservation);
      await tx.incrementTableVersion(table.id, table.version);

      const updatedEntry = await tx.updateWaitlist(entry.id, {
        status: 'PROMOTED',
        promotedReservationId: reservation.id,
      });

      await tx.insertOutboxEvent({
        id: `out-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        eventType: 'waitlist.promoted',
        aggregateType: 'Waitlist',
        aggregateId: updatedEntry.id,
        payload: {
          restaurantId: restaurant.id,
          waitlistId: updatedEntry.id,
          reservationId: reservation.id,
          confirmationCode: reservation.confirmationCode,
          tableCode: table.code,
          slotTime,
        },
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
        action: 'WAITLIST_PROMOTED',
        entityType: 'Waitlist',
        entityId: updatedEntry.id,
        actor: 'Host Desk',
        isolationLevel: tx.isolationLevel,
        beforeState: { status: 'WAITING' },
        afterState: { status: 'PROMOTED', reservationId: reservation.id, tableCode: table.code },
        metadata: { confirmationCode: reservation.confirmationCode },
        createdAt: nowIso,
      });

      return { entry: updatedEntry, reservation };
    },
    { lockKeys: [`waitlist:${waitlistId}`, `slot:${tableId}:${slotTime}`] }
  );

  return { ...txOutcome.result, txId: txOutcome.txId };
}
