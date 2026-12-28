import crypto from 'crypto';
import type { Request, Response } from 'express';
import { assertRestaurantAccess, resolveOwnerRestaurantId } from '../auth/jwt.ts';
import { getDb } from '../db/index.ts';
import type { OutboxStatus, ReservationStatus, WaitlistEntry } from '../db/types.ts';
import { NotFoundError } from '../errors.ts';
import { wsHub } from '../realtime/wsHub.ts';
import { runConcurrencyBurst, verifyDatabaseInvariants } from '../services/concurrencyService.ts';
import { flushPendingOutbox } from '../services/outboxWorker.ts';
import {
  expireStaleHolds,
  holdReservation,
  promoteWaitlistEntry,
  rescheduleReservation,
  transitionReservationStatus,
} from '../services/reservationService.ts';
import {
  burstTestSchema,
  createWaitlistSchema,
  holdReservationSchema,
  parseSafe,
  promoteWaitlistSchema,
  rescheduleSchema,
  sanitizeIdempotencyKey,
  versionedTransitionSchema,
} from '../validation.ts';

export async function listReservations(req: Request, res: Response) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined;
  const status =
    typeof req.query.status === 'string' && req.query.status
      ? (req.query.status as ReservationStatus)
      : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;

  const data = await db.readOnly(async (tx) => {
    const reservations = await tx.listReservations({ restaurantId, date, status, search });
    const restaurant = await tx.findRestaurantById(restaurantId);
    const tables = await tx.listTablesByRestaurant(restaurantId);
    return {
      reservations,
      tables,
      restaurants: restaurant ? [restaurant] : [],
    };
  });

  res.json(data);
}

export async function hold(req: Request, res: Response) {
  const body = parseSafe(holdReservationSchema, req.body);
  assertRestaurantAccess(req, body.restaurantId);

  const headerKey = sanitizeIdempotencyKey(req.header('Idempotency-Key'));
  const idempotencyKey = headerKey || body.idempotencyKey;

  const outcome = await holdReservation({
    ...body,
    idempotencyKey,
    actor: req.user!.email,
  });

  await flushPendingOutbox();
  res.setHeader('X-Transaction-Id', outcome.txId);
  res.setHeader('X-Idempotent-Replay', String(outcome.replayed));
  res.status(outcome.replayed ? 200 : 201).json(outcome);
}

export async function confirm(req: Request, res: Response) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    'CONFIRMED',
    body.expectedVersion,
    req.user!.email,
    body.reason,
    req.user!.restaurantIds
  );
  await flushPendingOutbox();
  res.setHeader('X-Transaction-Id', outcome.txId);
  res.json(outcome);
}

export async function seat(req: Request, res: Response) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    'SEATED',
    body.expectedVersion,
    req.user!.email,
    body.reason,
    req.user!.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}

export async function complete(req: Request, res: Response) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    'COMPLETED',
    body.expectedVersion,
    req.user!.email,
    body.reason,
    req.user!.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}

export async function cancel(req: Request, res: Response) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    'CANCELLED',
    body.expectedVersion,
    req.user!.email,
    body.reason,
    req.user!.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}

export async function reschedule(req: Request, res: Response) {
  const body = parseSafe(rescheduleSchema, req.body);
  const outcome = await rescheduleReservation(
    String(req.params.id),
    body.expectedVersion,
    body.targetTableId,
    body.targetDate,
    body.targetSlotTime,
    req.user!.email,
    req.user!.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}

export async function listWaitlist(req: Request, res: Response) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const entries = await db.readOnly((tx) => tx.listWaitlist(restaurantId));
  res.json({ waitlist: entries });
}

export async function createWaitlist(req: Request, res: Response) {
  const body = parseSafe(createWaitlistSchema, req.body);
  assertRestaurantAccess(req, body.restaurantId);

  const db = getDb();
  const { result: entry, txId } = await db.runInTransaction('waitlist.create', async (tx) => {
    const restaurant = await tx.findRestaurantById(body.restaurantId);
    if (!restaurant) throw new NotFoundError('Restaurant not found.');
    const nowIso = new Date().toISOString();
    const created: WaitlistEntry = {
      id: `wl-${crypto.randomUUID().slice(0, 8)}`,
      ...body,
      status: 'WAITING',
      priorityScore: 80 + body.partySize * 2,
      promotedReservationId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await tx.insertWaitlist(created);
    await tx.insertOutboxEvent({
      id: `out-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      eventType: 'waitlist.added',
      aggregateType: 'Waitlist',
      aggregateId: created.id,
      payload: {
        waitlistId: created.id,
        restaurantId: created.restaurantId,
        guestName: created.guestName,
        partySize: created.partySize,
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
      action: 'WAITLIST_ADDED',
      entityType: 'Waitlist',
      entityId: created.id,
      actor: req.user!.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: {
        guestName: created.guestName,
        partySize: created.partySize,
        preferredSlot: created.preferredSlot,
      },
      metadata: {},
      createdAt: nowIso,
    });
    return created;
  });
  await flushPendingOutbox();
  res.status(201).json({ entry, txId });
}

export async function promoteWaitlist(req: Request, res: Response) {
  const body = parseSafe(promoteWaitlistSchema, req.body);
  const outcome = await promoteWaitlistEntry(
    String(req.params.id),
    body.tableId,
    body.slotTime,
    req.user!.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}

export async function runBurst(req: Request, res: Response) {
  const body = parseSafe(burstTestSchema, req.body);
  assertRestaurantAccess(req, body.restaurantId);
  const report = await runConcurrencyBurst(body);
  res.json(report);
}

export async function checkInvariants(_req: Request, res: Response) {
  const report = await verifyDatabaseInvariants();
  res.json(report);
}

export async function getAudit(req: Request, res: Response) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
  const statusFilter =
    req.query.outboxStatus === 'PENDING' ||
    req.query.outboxStatus === 'PUBLISHED' ||
    req.query.outboxStatus === 'FAILED'
      ? (req.query.outboxStatus as OutboxStatus)
      : undefined;

  const payload = await db.readOnly(async (tx) => {
    const slotLocks = await tx.listSlotLocks(restaurantId);
    const outboxAll = await tx.listOutboxEvents(statusFilter);
    const outboxEvents = outboxAll.filter(
      (ev) => !ev.payload?.restaurantId || ev.payload.restaurantId === restaurantId
    );
    const auditLogs = await tx.listAuditLogs(limit);
    return {
      engine: db.getEngineStatus(),
      auditLogs,
      outboxEvents,
      slotLocks,
    };
  });
  res.json(payload);
}

export async function flushOutbox(_req: Request, res: Response) {
  const result = await flushPendingOutbox();
  res.json(result);
}

export async function sweepHolds(req: Request, res: Response) {
  const result = await expireStaleHolds(req.user!.email);
  await flushPendingOutbox();
  res.json(result);
}

export async function resetDemoState(_req: Request, res: Response) {
  const db = getDb();
  await db.resetDemoState();
  wsHub.broadcast({ type: 'state.reset', timestamp: new Date().toISOString() });
  res.json({ ok: true, engine: db.getEngineStatus() });
}
