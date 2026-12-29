import { CONFIG } from "../config.js";
import { getDb } from "../db/index.js";
import { wsHub } from "../realtime/wsHub.js";
import { expireStaleHolds } from "./reservationService.js";
let outboxTimer = null;
let sweeperTimer = null;
let flushing = false;
async function flushPendingOutbox() {
  if (flushing) return { publishedCount: 0 };
  flushing = true;
  try {
    const db = getDb();
    const pending = await db.readOnly((tx) => tx.listOutboxEvents("PENDING"));
    if (pending.length === 0) return { publishedCount: 0 };
    const { result: publishedCount } = await db.runInTransaction("outbox.publish", async (tx) => {
      let count = 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      for (const ev of pending) {
        await tx.updateOutboxEvent(ev.id, {
          status: "PUBLISHED",
          attempts: ev.attempts + 1,
          lastError: null,
          publishedAt: nowIso
        });
        wsHub.broadcast({
          type: ev.eventType,
          eventId: ev.id,
          payload: ev.payload,
          timestamp: nowIso
        });
        count += 1;
      }
      return count;
    });
    return { publishedCount };
  } finally {
    flushing = false;
  }
}
function startBackgroundWorkers() {
  if (!outboxTimer) {
    outboxTimer = setInterval(() => {
      flushPendingOutbox().catch((err) => {
        console.error("[OutboxWorker] Dispatch error:", err instanceof Error ? err.message : err);
      });
    }, CONFIG.OUTBOX_POLL_INTERVAL_MS);
  }
  if (!sweeperTimer) {
    sweeperTimer = setInterval(() => {
      expireStaleHolds("Auto TTL Sweeper").then((res) => {
        if (res.expiredCount > 0) {
          return flushPendingOutbox();
        }
      }).catch((err) => {
        console.error("[HoldSweeper] Sweep error:", err instanceof Error ? err.message : err);
      });
    }, CONFIG.HOLD_SWEEPER_INTERVAL_MS);
  }
}
function stopBackgroundWorkers() {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
}
export {
  flushPendingOutbox,
  startBackgroundWorkers,
  stopBackgroundWorkers
};
