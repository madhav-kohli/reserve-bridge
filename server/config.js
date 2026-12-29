const CONFIG = {
  PORT: Number(process.env.PORT || 3e3),
  MONGODB_URI: process.env.MONGODB_URI?.trim() || "",
  HOLD_TTL_SECONDS: Math.max(30, Number(process.env.HOLD_TTL_SECONDS || 300)),
  IDEMPOTENCY_TTL_SECONDS: 24 * 60 * 60,
  MAX_TX_RETRIES: 5,
  BASE_RETRY_DELAY_MS: 20,
  OUTBOX_POLL_INTERVAL_MS: 2500,
  HOLD_SWEEPER_INTERVAL_MS: 1e4,
  DATA_FILE: "data/reservebridge-wal.json",
  DEFAULT_SLOTS: ["17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30"]
};
export {
  CONFIG
};
