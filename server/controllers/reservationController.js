import crypto from "crypto";
import { assertRestaurantAccess, resolveOwnerRestaurantId } from "../auth/jwt.js";
import { getDb } from "../db/index.js";
import { NotFoundError } from "../errors.js";
import { wsHub } from "../realtime/wsHub.js";
import { runConcurrencyBurst, verifyDatabaseInvariants } from "../services/concurrencyService.js";
import { flushPendingOutbox } from "../services/outboxWorker.js";
import {
  expireStaleHolds,
  holdReservation,
  promoteWaitlistEntry,
  rescheduleReservation,
  transitionReservationStatus
} from "../services/reservationService.js";
import {
  burstTestSchema,
  createWaitlistSchema,
  holdReservationSchema,
  parseSafe,
  promoteWaitlistSchema,
  rescheduleSchema,
  sanitizeIdempotencyKey,
  versionedTransitionSchema
} from "../validation.js";
async function listReservations(req, res) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const date = typeof req.query.date === "string" && req.query.date ? req.query.date : void 0;
  const status = typeof req.query.status === "string" && req.query.status ? req.query.status : void 0;
  const search = typeof req.query.search === "string" ? req.query.search : void 0;
  const data = await db.readOnly(async (tx) => {
    const reservations = await tx.listReservations({ restaurantId, date, status, search });
    const restaurant = await tx.findRestaurantById(restaurantId);
    const tables = await tx.listTablesByRestaurant(restaurantId);
    return {
      reservations,
      tables,
      restaurants: restaurant ? [restaurant] : []
    };
  });
  res.json(data);
}
async function hold(req, res) {
  const body = parseSafe(holdReservationSchema, req.body);
  assertRestaurantAccess(req, body.restaurantId);
  const headerKey = sanitizeIdempotencyKey(req.header("Idempotency-Key"));
  const idempotencyKey = headerKey || body.idempotencyKey;
  const outcome = await holdReservation({
    ...body,
    idempotencyKey,
    actor: req.user.email
  });
  await flushPendingOutbox();
  res.setHeader("X-Transaction-Id", outcome.txId);
  res.setHeader("X-Idempotent-Replay", String(outcome.replayed));
  res.status(outcome.replayed ? 200 : 201).json(outcome);
}
async function confirm(req, res) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    "CONFIRMED",
    body.expectedVersion,
    req.user.email,
    body.reason,
    req.user.restaurantIds
  );
  await flushPendingOutbox();
  res.setHeader("X-Transaction-Id", outcome.txId);
  res.json(outcome);
}
async function seat(req, res) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    "SEATED",
    body.expectedVersion,
    req.user.email,
    body.reason,
    req.user.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}
async function complete(req, res) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    "COMPLETED",
    body.expectedVersion,
    req.user.email,
    body.reason,
    req.user.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}
async function cancel(req, res) {
  const body = parseSafe(versionedTransitionSchema, req.body);
  const outcome = await transitionReservationStatus(
    String(req.params.id),
    "CANCELLED",
    body.expectedVersion,
    req.user.email,
    body.reason,
    req.user.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}
async function reschedule(req, res) {
  const body = parseSafe(rescheduleSchema, req.body);
  const outcome = await rescheduleReservation(
    String(req.params.id),
    body.expectedVersion,
    body.targetTableId,
    body.targetDate,
    body.targetSlotTime,
    req.user.email,
    req.user.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}
async function listWaitlist(req, res) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const entries = await db.readOnly((tx) => tx.listWaitlist(restaurantId));
  res.json({ waitlist: entries });
}
async function createWaitlist(req, res) {
  const body = parseSafe(createWaitlistSchema, req.body);
  assertRestaurantAccess(req, body.restaurantId);
  const db = getDb();
  const { result: entry, txId } = await db.runInTransaction("waitlist.create", async (tx) => {
    const restaurant = await tx.findRestaurantById(body.restaurantId);
    if (!restaurant) throw new NotFoundError("Restaurant not found.");
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const created = {
      id: `wl-${crypto.randomUUID().slice(0, 8)}`,
      ...body,
      status: "WAITING",
      priorityScore: 80 + body.partySize * 2,
      promotedReservationId: null,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await tx.insertWaitlist(created);
    await tx.insertOutboxEvent({
      id: `out-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      eventType: "waitlist.added",
      aggregateType: "Waitlist",
      aggregateId: created.id,
      payload: {
        waitlistId: created.id,
        restaurantId: created.restaurantId,
        guestName: created.guestName,
        partySize: created.partySize
      },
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
      action: "WAITLIST_ADDED",
      entityType: "Waitlist",
      entityId: created.id,
      actor: req.user.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: {
        guestName: created.guestName,
        partySize: created.partySize,
        preferredSlot: created.preferredSlot
      },
      metadata: {},
      createdAt: nowIso
    });
    return created;
  });
  await flushPendingOutbox();
  res.status(201).json({ entry, txId });
}
async function promoteWaitlist(req, res) {
  const body = parseSafe(promoteWaitlistSchema, req.body);
  const outcome = await promoteWaitlistEntry(
    String(req.params.id),
    body.tableId,
    body.slotTime,
    req.user.restaurantIds
  );
  await flushPendingOutbox();
  res.json(outcome);
}
async function runBurst(req, res) {
  const body = parseSafe(burstTestSchema, req.body);
  assertRestaurantAccess(req, body.restaurantId);
  const report = await runConcurrencyBurst(body);
  res.json(report);
}
async function checkInvariants(_req, res) {
  const report = await verifyDatabaseInvariants();
  res.json(report);
}
async function getAudit(req, res) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
  const statusFilter = req.query.outboxStatus === "PENDING" || req.query.outboxStatus === "PUBLISHED" || req.query.outboxStatus === "FAILED" ? req.query.outboxStatus : void 0;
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
      slotLocks
    };
  });
  res.json(payload);
}
async function flushOutbox(_req, res) {
  const result = await flushPendingOutbox();
  res.json(result);
}
async function sweepHolds(req, res) {
  const result = await expireStaleHolds(req.user.email);
  await flushPendingOutbox();
  res.json(result);
}
async function resetDemoState(_req, res) {
  const db = getDb();
  await db.resetDemoState();
  wsHub.broadcast({ type: "state.reset", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
  res.json({ ok: true, engine: db.getEngineStatus() });
}
export {
  cancel,
  checkInvariants,
  complete,
  confirm,
  createWaitlist,
  flushOutbox,
  getAudit,
  hold,
  listReservations,
  listWaitlist,
  promoteWaitlist,
  reschedule,
  resetDemoState,
  runBurst,
  seat,
  sweepHolds
};
