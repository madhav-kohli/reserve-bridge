import { CONFIG } from '../config.ts';
import { getDb } from '../db/index.ts';
import { wsHub } from '../realtime/wsHub.ts';
import { expireStaleHolds } from './reservationService.ts';

let outboxTimer: NodeJS.Timeout | null = null;
let sweeperTimer: NodeJS.Timeout | null = null;
let flushing = false;

export async function flushPendingOutbox(): Promise<{ publishedCount: number }> {
  if (flushing) return { publishedCount: 0 };
  flushing = true;
  try {
    const db = getDb();
    const pending = await db.readOnly((tx) => tx.listOutboxEvents('PENDING'));
    if (pending.length === 0) return { publishedCount: 0 };

    const { result: publishedCount } = await db.runInTransaction('outbox.publish', async (tx) => {
      let count = 0;
      const nowIso = new Date().toISOString();
      for (const ev of pending) {
        await tx.updateOutboxEvent(ev.id, {
          status: 'PUBLISHED',
          attempts: ev.attempts + 1,
          lastError: null,
          publishedAt: nowIso,
        });
        wsHub.broadcast({
          type: ev.eventType,
          eventId: ev.id,
          payload: ev.payload,
          timestamp: nowIso,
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

export function startBackgroundWorkers(): void {
  if (!outboxTimer) {
    outboxTimer = setInterval(() => {
      flushPendingOutbox().catch((err) => {
        console.error('[OutboxWorker] Dispatch error:', err instanceof Error ? err.message : err);
      });
    }, CONFIG.OUTBOX_POLL_INTERVAL_MS);
  }

  if (!sweeperTimer) {
    sweeperTimer = setInterval(() => {
      expireStaleHolds('Auto TTL Sweeper')
        .then((res) => {
          if (res.expiredCount > 0) {
            return flushPendingOutbox();
          }
        })
        .catch((err) => {
          console.error('[HoldSweeper] Sweep error:', err instanceof Error ? err.message : err);
        });
    }, CONFIG.HOLD_SWEEPER_INTERVAL_MS);
  }
}

export function stopBackgroundWorkers(): void {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
}
