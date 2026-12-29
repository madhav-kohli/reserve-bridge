import crypto from "crypto";
import { getDb } from "../db/index.js";
import { ConflictError } from "../errors.js";
const writeHits = /* @__PURE__ */ new Map();
function rateLimitWrites(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || "local";
  const now = Date.now();
  const windowMs = 6e4;
  const maxPerMin = 120;
  const hits = (writeHits.get(key) || []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxPerMin) {
    res.setHeader("Retry-After", "60");
    return res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please wait a minute and try again."
      }
    });
  }
  hits.push(now);
  writeHits.set(key, hits);
  next();
}
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}
function hashApiKey(rawKey) {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}
function toSafeApiKey(record) {
  return {
    id: record.id,
    restaurantId: record.restaurantId,
    channelName: record.channelName,
    label: record.label,
    keyPrefix: record.keyPrefix,
    isActive: record.isActive,
    lastUsedAt: record.lastUsedAt,
    totalBookings: record.totalBookings,
    createdBy: record.createdBy,
    createdAt: record.createdAt
  };
}
async function pickOpenTableForParty(restaurantId, date, slotTime, partySize, preferredTableId) {
  const db = getDb();
  return db.readOnly(async (tx) => {
    const tables = await tx.listTablesByRestaurant(restaurantId);
    const locks = await tx.listSlotLocks(restaurantId, date);
    const nowMs = Date.now();
    const isLocked = (tableId) => locks.some(
      (l) => l.tableId === tableId && l.slotTime === slotTime && (!l.expiresAt || new Date(l.expiresAt).getTime() > nowMs)
    );
    if (preferredTableId) {
      return preferredTableId;
    }
    const candidates = tables.filter(
      (t) => t.isActive && partySize >= t.minCapacity && partySize <= t.capacity && !isLocked(t.id)
    ).sort((a, b) => a.capacity - b.capacity);
    if (candidates.length === 0) {
      throw new ConflictError(
        `No free tables available for ${partySize} guests at ${slotTime} on ${date}.`,
        "NO_TABLE_AVAILABLE"
      );
    }
    return candidates[0].id;
  });
}
const IMAGE_PRESETS = {
  courtyard: "/src/assets/images/indian_courtyard_restaurant_1798465827020.jpg",
  bistro: "/src/assets/images/restaurant_bistro_interior_1798464639600.jpg",
  counter: "/src/assets/images/restaurant_chef_counter_1798464638372.jpg"
};
const DEFAULT_OPEN_SLOTS = [
  "18:00",
  "18:30",
  "19:00",
  "19:30",
  "20:00",
  "20:30",
  "21:00",
  "21:30",
  "22:00"
];
function slugifyName(name) {
  const cleaned = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  return cleaned || "restaurant";
}
function makeConfirmationCode() {
  const num = crypto.randomInt(1e3, 9999);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return `RB-${chars[crypto.randomInt(0, chars.length)]}${chars[crypto.randomInt(0, chars.length)]}${num}`;
}
export {
  DEFAULT_OPEN_SLOTS,
  IMAGE_PRESETS,
  asyncHandler,
  hashApiKey,
  makeConfirmationCode,
  pickOpenTableForParty,
  rateLimitWrites,
  slugifyName,
  toSafeApiKey
};
