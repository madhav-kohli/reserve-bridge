import { z } from 'zod';
import { ValidationError } from './errors.ts';

// Reject any nested keys starting with '$' or containing '.' to block NoSQL operator injection
function hasUnsafeKey(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasUnsafeKey);
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('__proto__') || key.includes('constructor')) {
      return true;
    }
    if (hasUnsafeKey(nested)) return true;
  }
  return false;
}

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const holdReservationSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64),
    tableId: z.string().trim().min(1).max(64),
    date: z.string().trim().regex(dateRegex, 'Date must be formatted as YYYY-MM-DD'),
    slotTime: z.string().trim().regex(timeRegex, 'Time slot must be formatted as HH:mm'),
    partySize: z.number().int().min(1).max(20),
    guestName: z.string().trim().min(2).max(100),
    guestEmail: z.string().trim().email().max(150),
    guestPhone: z.string().trim().min(7).max(32),
    notes: z.string().trim().max(400).optional().default(''),
    source: z
      .enum([
        'Walk-In',
        'Phone',
        'Booking Link',
        'Website',
        'Zomato',
        'EazyDiner',
        'Google Reserve',
        'WhatsApp',
      ])
      .optional()
      .default('Phone'),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    simulateTransientFault: z.boolean().optional().default(false),
  })
  .strict();

export const versionedTransitionSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    reason: z.string().trim().max(240).optional().default(''),
    actor: z.string().trim().min(1).max(80).optional().default('Host Desk'),
  })
  .strict();

export const rescheduleSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    targetTableId: z.string().trim().min(1).max(64),
    targetDate: z.string().trim().regex(dateRegex),
    targetSlotTime: z.string().trim().regex(timeRegex),
    actor: z.string().trim().min(1).max(80).optional().default('Host Desk'),
  })
  .strict();

export const updateRulesSchema = z
  .object({
    holdTtlSeconds: z.number().int().min(30).max(1800),
    maxPartySize: z.number().int().min(2).max(24),
    cancellationWindowMinutes: z.number().int().min(0).max(1440),
    slotDurationMinutes: z.number().int().min(30).max(240),
  })
  .strict();

export const createWaitlistSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64),
    guestName: z.string().trim().min(2).max(100),
    guestEmail: z.string().trim().email().max(150),
    guestPhone: z.string().trim().min(7).max(32),
    partySize: z.number().int().min(1).max(20),
    date: z.string().trim().regex(dateRegex),
    preferredSlot: z.string().trim().regex(timeRegex),
    notes: z.string().trim().max(300).optional().default(''),
  })
  .strict();

export const promoteWaitlistSchema = z
  .object({
    tableId: z.string().trim().min(1).max(64),
    slotTime: z.string().trim().regex(timeRegex),
  })
  .strict();

export const burstTestSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64),
    tableId: z.string().trim().min(1).max(64),
    date: z.string().trim().regex(dateRegex),
    slotTime: z.string().trim().regex(timeRegex),
    concurrency: z.number().int().min(2).max(50),
    scenario: z.enum(['race-condition', 'idempotency-replay', 'transient-retry']),
    partySize: z.number().int().min(1).max(12).optional().default(2),
  })
  .strict();

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().max(150),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  })
  .strict();

export const createRestaurantSchema = z
  .object({
    name: z.string().trim().min(2, 'Restaurant name is required').max(80),
    cuisine: z.string().trim().min(2, 'Cuisine is required').max(60),
    neighborhood: z.string().trim().min(2, 'Area / neighborhood is required').max(60),
    city: z.string().trim().min(2, 'City is required').max(60),
    tableCount: z.number().int().min(2).max(20).optional().default(6),
    maxPartySize: z.number().int().min(2).max(20).optional().default(8),
    slotDurationMinutes: z.number().int().min(30).max(240).optional().default(90),
    holdTtlSeconds: z.number().int().min(30).max(1800).optional().default(300),
    imagePreset: z.enum(['courtyard', 'bistro', 'counter']).optional().default('courtyard'),
    seedSampleBookings: z.boolean().optional().default(true),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(150),
    password: z.string().min(1).max(128),
  })
  .strict();

export const createApiKeySchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64).optional(),
    channelName: z.enum(['Website', 'Zomato', 'EazyDiner', 'Google Reserve', 'WhatsApp']),
    label: z.string().trim().min(2).max(60),
  })
  .strict();

export const inboundBookingSchema = z
  .object({
    tableId: z.string().trim().min(1).max(64).optional(),
    date: z.string().trim().regex(dateRegex, 'Date must be formatted as YYYY-MM-DD'),
    slotTime: z.string().trim().regex(timeRegex, 'Time slot must be formatted as HH:mm'),
    partySize: z.number().int().min(1).max(20),
    guestName: z.string().trim().min(2).max(100),
    guestEmail: z.string().trim().email().max(150),
    guestPhone: z.string().trim().min(7).max(32),
    notes: z.string().trim().max(400).optional().default(''),
    autoConfirm: z.boolean().optional().default(true),
  })
  .strict();

export const simulateChannelSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64).optional(),
    channelName: z.enum(['Website', 'Zomato', 'EazyDiner', 'Google Reserve', 'WhatsApp']),
    date: z.string().trim().regex(dateRegex),
    slotTime: z.string().trim().regex(timeRegex),
    partySize: z.number().int().min(1).max(12),
    guestName: z.string().trim().min(2).max(100),
    guestEmail: z.string().trim().email().max(150),
    guestPhone: z.string().trim().min(7).max(32),
    autoConfirm: z.boolean().optional().default(true),
  })
  .strict();

export const publicBookSchema = z
  .object({
    date: z.string().trim().regex(dateRegex, 'Date must be formatted as YYYY-MM-DD'),
    slotTime: z.string().trim().regex(timeRegex, 'Time slot must be formatted as HH:mm'),
    partySize: z.number().int().min(1).max(20),
    guestName: z.string().trim().min(2, 'Please enter your name').max(100),
    guestPhone: z.string().trim().min(7, 'Please enter a valid phone number').max(32),
    guestEmail: z
      .string()
      .trim()
      .email('Please enter a valid email')
      .max(150)
      .optional()
      .or(z.literal('')),
    notes: z.string().trim().max(300).optional().default(''),
  })
  .strict();

export const createMenuItemSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(2).max(80),
    category: z.enum(['Starters', 'Mains', 'Breads & Rice', 'Drinks', 'Desserts']),
    description: z.string().trim().max(200).optional().default(''),
    price: z.number().min(1).max(100000),
    isVeg: z.boolean().optional().default(true),
    prepMinutes: z.number().int().min(1).max(120).optional().default(12),
  })
  .strict();

export const updateMenuItemSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    category: z.enum(['Starters', 'Mains', 'Breads & Rice', 'Drinks', 'Desserts']).optional(),
    description: z.string().trim().max(200).optional(),
    price: z.number().min(1).max(100000).optional(),
    isVeg: z.boolean().optional(),
    isAvailable: z.boolean().optional(),
    prepMinutes: z.number().int().min(1).max(120).optional(),
  })
  .strict();

export const openOrderSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64).optional(),
    tableId: z.string().trim().min(1).max(64),
    reservationId: z.string().trim().min(1).max(64).nullable().optional(),
    guestName: z.string().trim().min(1).max(80).optional().default('Walk-in Guest'),
    partySize: z.number().int().min(1).max(24).optional().default(2),
  })
  .strict();

export const addOrderItemSchema = z
  .object({
    menuItemId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(50).optional().default(1),
    note: z.string().trim().max(160).optional().default(''),
  })
  .strict();

export const updateOrderItemQtySchema = z
  .object({
    quantity: z.number().int().min(0).max(50),
    note: z.string().trim().max(160).optional(),
  })
  .strict();

export const updateOrderChargesSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    discountPercent: z.number().min(0).max(50),
    serviceChargePercent: z.number().min(0).max(15),
    markBillRequested: z.boolean().optional(),
  })
  .strict();

export const settleOrderSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    paymentMethod: z.enum(['UPI', 'CARD', 'CASH']),
  })
  .strict();

export const updateKotStatusSchema = z
  .object({
    status: z.enum(['NEW', 'PREPARING', 'READY', 'SERVED']),
  })
  .strict();

export function parseSafe<T extends z.ZodTypeAny>(schema: T, payload: unknown): z.infer<T> {
  if (hasUnsafeKey(payload)) {
    throw new ValidationError('Input payload contains disallowed operator keys.');
  }
  const result = schema.safeParse(payload);
  if (!result.success) {
    const fieldErrors = result.error.flatten().fieldErrors;
    throw new ValidationError('Request validation failed.', { fieldErrors });
  }
  return result.data;
}

export function sanitizeIdempotencyKey(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 8 || trimmed.length > 128) return undefined;
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return undefined;
  return trimmed;
}
