import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/index.ts';
import type { ApiKeyRecord, SafeApiKey } from '../db/types.ts';
import { ConflictError } from '../errors.ts';

// Lightweight in-memory sliding-window rate limiter per IP for write endpoints
const writeHits = new Map<string, number[]>();

export function rateLimitWrites(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || req.socket.remoteAddress || 'local';
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerMin = 120;
  const hits = (writeHits.get(key) || []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxPerMin) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a minute and try again.',
      },
    });
  }
  hits.push(now);
  writeHits.set(key, hits);
  next();
}

export function asyncHandler(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function toSafeApiKey(record: ApiKeyRecord): SafeApiKey {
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
    createdAt: record.createdAt,
  };
}

export async function pickOpenTableForParty(
  restaurantId: string,
  date: string,
  slotTime: string,
  partySize: number,
  preferredTableId?: string
): Promise<string> {
  const db = getDb();
  return db.readOnly(async (tx) => {
    const tables = await tx.listTablesByRestaurant(restaurantId);
    const locks = await tx.listSlotLocks(restaurantId, date);
    const nowMs = Date.now();

    const isLocked = (tableId: string) =>
      locks.some(
        (l) =>
          l.tableId === tableId &&
          l.slotTime === slotTime &&
          (!l.expiresAt || new Date(l.expiresAt).getTime() > nowMs)
      );

    if (preferredTableId) {
      return preferredTableId;
    }

    // Best-fit table selection: smallest available table that seats the party
    const candidates = tables
      .filter(
        (t) =>
          t.isActive &&
          partySize >= t.minCapacity &&
          partySize <= t.capacity &&
          !isLocked(t.id)
      )
      .sort((a, b) => a.capacity - b.capacity);

    if (candidates.length === 0) {
      throw new ConflictError(
        `No free tables available for ${partySize} guests at ${slotTime} on ${date}.`,
        'NO_TABLE_AVAILABLE'
      );
    }
    return candidates[0].id;
  });
}

export const IMAGE_PRESETS: Record<'courtyard' | 'bistro' | 'counter', string> = {
  courtyard: '/src/assets/images/indian_courtyard_restaurant_1798465827020.jpg',
  bistro: '/src/assets/images/restaurant_bistro_interior_1798464639600.jpg',
  counter: '/src/assets/images/restaurant_chef_counter_1798464638372.jpg',
};

export const DEFAULT_OPEN_SLOTS = [
  '18:00',
  '18:30',
  '19:00',
  '19:30',
  '20:00',
  '20:30',
  '21:00',
  '21:30',
  '22:00',
];

export function slugifyName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || 'restaurant';
}

export function makeConfirmationCode(): string {
  const num = crypto.randomInt(1000, 9999);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return `RB-${chars[crypto.randomInt(0, chars.length)]}${chars[crypto.randomInt(0, chars.length)]}${num}`;
}
