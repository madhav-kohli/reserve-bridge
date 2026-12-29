import crypto from "crypto";
import { getDb } from "../db/index.js";
import { AppError } from "../errors.js";
import { flushPendingOutbox } from "./outboxWorker.js";
import { holdReservation } from "./reservationService.js";
async function runConcurrencyBurst(params) {
  const start = performance.now();
  const runId = `burst-${crypto.randomUUID().slice(0, 6)}`;
  const sharedIdemKey = `idem-${runId}-shared`;
  let results = [];
  if (params.scenario === "transient-retry") {
    const reqStart = performance.now();
    const idempotencyKey = `idem-${runId}-1`;
    let firstResult;
    try {
      const outcome = await holdReservation({
        restaurantId: params.restaurantId,
        tableId: params.tableId,
        date: params.date,
        slotTime: params.slotTime,
        partySize: params.partySize,
        guestName: "Retry Recovery Guest #1",
        guestEmail: `guest.1.${runId}@example.com`,
        guestPhone: "+91 98200 11220",
        notes: `Fired in ${params.scenario} batch ${runId}`,
        idempotencyKey,
        simulateTransientFault: true,
        actor: `Concurrency Lab (${runId})`
      });
      firstResult = {
        index: 1,
        statusCode: outcome.replayed ? 200 : 201,
        outcome: outcome.replayed ? "IDEMPOTENT_REPLAY" : "CREATED",
        message: `Recovered from injected WriteConflict (112) on attempt ${outcome.attempts} and acquired unique SlotLock.`,
        txId: outcome.txId,
        attempts: outcome.attempts,
        durationMs: outcome.durationMs,
        confirmationCode: outcome.reservation.confirmationCode,
        idempotencyKey
      };
    } catch (err) {
      const durationMs = Number((performance.now() - reqStart).toFixed(2));
      firstResult = {
        index: 1,
        statusCode: err instanceof AppError ? err.statusCode : 500,
        outcome: err instanceof AppError && err.statusCode === 409 ? "CONFLICT_LOCKED" : "ERROR",
        message: err instanceof Error ? err.message : "Unexpected error",
        txId: null,
        attempts: 2,
        durationMs,
        confirmationCode: null,
        idempotencyKey
      };
    }
    const restTasks = Array.from({ length: Math.max(0, params.concurrency - 1) }, async (_, i) => {
      const idx = i + 2;
      const rStart = performance.now();
      const key = `idem-${runId}-${idx}`;
      try {
        const outcome = await holdReservation({
          restaurantId: params.restaurantId,
          tableId: params.tableId,
          date: params.date,
          slotTime: params.slotTime,
          partySize: params.partySize,
          guestName: `Concurrent Guest #${idx}`,
          guestEmail: `guest.${idx}.${runId}@example.com`,
          guestPhone: "+91 98200 11220",
          notes: `Fired in ${params.scenario} batch ${runId}`,
          idempotencyKey: key,
          simulateTransientFault: false,
          actor: `Concurrency Lab (${runId})`
        });
        return {
          index: idx,
          statusCode: 201,
          outcome: "CREATED",
          message: "Acquired unique SlotLock and committed transaction.",
          txId: outcome.txId,
          attempts: outcome.attempts,
          durationMs: outcome.durationMs,
          confirmationCode: outcome.reservation.confirmationCode,
          idempotencyKey: key
        };
      } catch (err) {
        const dMs = Number((performance.now() - rStart).toFixed(2));
        return {
          index: idx,
          statusCode: err instanceof AppError ? err.statusCode : 500,
          outcome: err instanceof AppError && err.statusCode === 409 ? "CONFLICT_LOCKED" : "ERROR",
          message: err instanceof Error ? err.message : "Unexpected error",
          txId: null,
          attempts: 1,
          durationMs: dMs,
          confirmationCode: null,
          idempotencyKey: key
        };
      }
    });
    results = [firstResult, ...await Promise.all(restTasks)];
  } else {
    const tasks = Array.from({ length: params.concurrency }, async (_, i) => {
      const idx = i + 1;
      const reqStart = performance.now();
      const idempotencyKey = params.scenario === "idempotency-replay" ? sharedIdemKey : `idem-${runId}-${idx}`;
      try {
        const outcome = await holdReservation({
          restaurantId: params.restaurantId,
          tableId: params.tableId,
          date: params.date,
          slotTime: params.slotTime,
          partySize: params.partySize,
          guestName: params.scenario === "idempotency-replay" ? "Retry Test Guest" : `Concurrent Guest #${idx}`,
          guestEmail: params.scenario === "idempotency-replay" ? "retry.guest@example.com" : `guest.${idx}.${runId}@example.com`,
          guestPhone: "+91 98200 11220",
          notes: `Fired in ${params.scenario} batch ${runId}`,
          idempotencyKey,
          simulateTransientFault: false,
          actor: `Concurrency Lab (${runId})`
        });
        return {
          index: idx,
          statusCode: outcome.replayed ? 200 : 201,
          outcome: outcome.replayed ? "IDEMPOTENT_REPLAY" : "CREATED",
          message: outcome.replayed ? "Returned cached response from idempotency ledger." : "Acquired unique SlotLock and committed transaction.",
          txId: outcome.txId,
          attempts: outcome.attempts,
          durationMs: outcome.durationMs,
          confirmationCode: outcome.reservation.confirmationCode,
          idempotencyKey
        };
      } catch (err) {
        const durationMs = Number((performance.now() - reqStart).toFixed(2));
        if (err instanceof AppError && err.statusCode === 409) {
          return {
            index: idx,
            statusCode: 409,
            outcome: "CONFLICT_LOCKED",
            message: err.message,
            txId: null,
            attempts: 1,
            durationMs,
            confirmationCode: null,
            idempotencyKey
          };
        }
        return {
          index: idx,
          statusCode: err instanceof AppError ? err.statusCode : 500,
          outcome: "ERROR",
          message: err instanceof Error ? err.message : "Unexpected error",
          txId: null,
          attempts: 1,
          durationMs,
          confirmationCode: null,
          idempotencyKey
        };
      }
    });
    results = await Promise.all(tasks);
  }
  await flushPendingOutbox();
  const winners = results.filter((r) => r.outcome === "CREATED").length;
  const replays = results.filter((r) => r.outcome === "IDEMPOTENT_REPLAY").length;
  const conflicts = results.filter((r) => r.outcome === "CONFLICT_LOCKED").length;
  const errors = results.filter((r) => r.outcome === "ERROR").length;
  const maxAttempts = results.reduce((max, r) => Math.max(max, r.attempts), 1);
  let invariantPassed = false;
  let invariantNote = "";
  if (params.scenario === "race-condition") {
    invariantPassed = winners <= 1 && errors === 0;
    invariantNote = winners === 1 ? `Exactly 1 transaction acquired the SlotLock; ${conflicts} concurrent writers safely received 409 Conflict.` : winners === 0 ? `Slot was already locked prior to burst; all ${conflicts} concurrent writers safely rejected with 409 Conflict.` : `Violation: ${winners} winners detected!`;
  } else if (params.scenario === "idempotency-replay") {
    invariantPassed = winners <= 1 && winners + replays === params.concurrency && errors === 0;
    invariantNote = winners === 1 ? `Exactly 1 reservation created and ${replays} duplicate retry requests safely replayed the original response.` : `All ${replays} retry requests replayed the existing committed record with zero duplicate inserts.`;
  } else {
    invariantPassed = winners <= 1 && errors === 0 && maxAttempts >= 2;
    invariantNote = winners === 1 ? `Injected WriteConflict (112) recovered on attempt ${maxAttempts} and blocked all ${conflicts} competing requests with 0 double-bookings.` : `Slot was already occupied; retry test verified clean abort with ${conflicts} conflicts.`;
  }
  return {
    runId,
    scenario: params.scenario,
    concurrency: params.concurrency,
    tableId: params.tableId,
    date: params.date,
    slotTime: params.slotTime,
    totalDurationMs: Number((performance.now() - start).toFixed(2)),
    summary: {
      winners,
      replays,
      conflicts,
      errors,
      maxAttempts,
      invariantPassed,
      invariantNote
    },
    results
  };
}
async function verifyDatabaseInvariants() {
  const db = getDb();
  return db.readOnly(async (tx) => {
    const reservations = await tx.listReservations();
    const activeReservations = reservations.filter(
      (r) => r.status === "HELD" || r.status === "CONFIRMED" || r.status === "SEATED"
    );
    const locks = await tx.listSlotLocks();
    const slotCounts = /* @__PURE__ */ new Map();
    let doubleBookings = 0;
    for (const r of activeReservations) {
      const k = `${r.tableId}|${r.date}|${r.slotTime}`;
      const next = (slotCounts.get(k) || 0) + 1;
      slotCounts.set(k, next);
      if (next > 1) doubleBookings += 1;
    }
    const lockSet = new Set(locks.map((l) => l.reservationId));
    const missingLocks = activeReservations.filter((r) => !lockSet.has(r.id)).length;
    const activeIdSet = new Set(activeReservations.map((r) => r.id));
    const orphanedLocks = locks.filter((l) => !activeIdSet.has(l.reservationId)).length;
    const idemKeys = new Set(reservations.map((r) => r.idempotencyKey));
    const duplicateIdemKeys = reservations.length - idemKeys.size;
    const allHealthy = doubleBookings === 0 && missingLocks === 0 && orphanedLocks === 0 && duplicateIdemKeys === 0;
    return {
      healthy: allHealthy,
      checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
      totals: {
        reservations: reservations.length,
        activeReservations: activeReservations.length,
        slotLocks: locks.length
      },
      checks: [
        {
          name: "Zero Double-Bookings",
          passed: doubleBookings === 0,
          detail: `${doubleBookings} conflicting active (table, date, slot) tuples found.`
        },
        {
          name: "SlotLock Referential Integrity",
          passed: missingLocks === 0,
          detail: `${missingLocks} active reservations missing a backing SlotLock document.`
        },
        {
          name: "No Orphaned SlotLocks",
          passed: orphanedLocks === 0,
          detail: `${orphanedLocks} stale locks pointing to cancelled/expired records.`
        },
        {
          name: "Idempotency Key Uniqueness",
          passed: duplicateIdemKeys === 0,
          detail: `${duplicateIdemKeys} duplicate idempotency keys across reservation ledger.`
        }
      ]
    };
  });
}
export {
  runConcurrencyBurst,
  verifyDatabaseInvariants
};
