import mongoose, { Schema } from 'mongoose';

/**
 * Production Mongoose Schemas for MongoDB Replica Set deployments.
 *
 * Key ACID & Concurrency safeguards enforced at the database layer:
 * 1. SlotLock compound unique index `{ tableId, date, slotTime }` guarantees zero double-booking
 *    under concurrent writers even across horizontally scaled Node.js instances.
 * 2. IdempotencyRecord unique index on `{ key }` guarantees exactly-once booking semantics on retry.
 * 3. Reservation `version` field enforces Optimistic Concurrency Control (OCC) on state transitions.
 * 4. OutboxEvent written inside the exact same multi-document transaction enables reliable async events.
 * 5. AuditLog stores immutable before/after snapshots keyed by `txId` for full traceability.
 */

const RestaurantSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    ownerId: { type: String, default: null, index: true },
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    cuisine: { type: String, required: true },
    neighborhood: { type: String, required: true },
    city: { type: String, required: true },
    imageUrl: { type: String, required: true },
    timezone: { type: String, required: true, default: 'UTC' },
    slotDurationMinutes: { type: Number, required: true, default: 90 },
    holdTtlSeconds: { type: Number, required: true, default: 300 },
    maxPartySize: { type: Number, required: true, default: 8 },
    cancellationWindowMinutes: { type: Number, required: true, default: 120 },
    openSlots: { type: [String], required: true, default: [] },
    updatedAt: { type: String, required: true },
  },
  { collection: 'restaurants', versionKey: false }
);

const TableSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: String, required: true, index: true },
    code: { type: String, required: true },
    label: { type: String, required: true },
    zone: { type: String, enum: ['Main Dining', 'Window', 'Counter', 'Private'], required: true },
    minCapacity: { type: Number, required: true, min: 1 },
    capacity: { type: Number, required: true, min: 1 },
    isActive: { type: Boolean, required: true, default: true },
    version: { type: Number, required: true, default: 1 },
    updatedAt: { type: String, required: true },
  },
  { collection: 'tables', versionKey: false }
);
TableSchema.index({ restaurantId: 1, code: 1 }, { unique: true });

const ReservationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    confirmationCode: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: String, required: true, index: true },
    tableId: { type: String, required: true, index: true },
    guestName: { type: String, required: true },
    guestEmail: { type: String, required: true },
    guestPhone: { type: String, required: true },
    partySize: { type: Number, required: true, min: 1 },
    date: { type: String, required: true, index: true },
    slotTime: { type: String, required: true },
    slotStart: { type: String, required: true },
    slotEnd: { type: String, required: true },
    status: {
      type: String,
      enum: ['HELD', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'EXPIRED'],
      required: true,
      index: true,
    },
    source: {
      type: String,
      enum: [
        'Walk-In',
        'Phone',
        'Booking Link',
        'Website',
        'Zomato',
        'EazyDiner',
        'Google Reserve',
        'WhatsApp',
      ],
      required: true,
      default: 'Phone',
    },
    notes: { type: String, default: '' },
    idempotencyKey: { type: String, required: true, unique: true },
    holdExpiresAt: { type: String, default: null },
    confirmedAt: { type: String, default: null },
    seatedAt: { type: String, default: null },
    completedAt: { type: String, default: null },
    cancelledAt: { type: String, default: null },
    txId: { type: String, required: true },
    version: { type: Number, required: true, default: 1 },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'reservations', versionKey: false }
);
ReservationSchema.index({ restaurantId: 1, date: 1, slotTime: 1, status: 1 });

const SlotLockSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    restaurantId: { type: String, required: true, index: true },
    tableId: { type: String, required: true },
    date: { type: String, required: true },
    slotTime: { type: String, required: true },
    reservationId: { type: String, required: true, unique: true },
    expiresAt: { type: String, default: null },
    createdAt: { type: String, required: true },
  },
  { collection: 'slot_locks', versionKey: false }
);
// Physical ACID mutual-exclusion constraint preventing double booking
SlotLockSchema.index({ tableId: 1, date: 1, slotTime: 1 }, { unique: true });

const IdempotencyRecordSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    requestHash: { type: String, required: true },
    endpoint: { type: String, required: true },
    responseStatus: { type: Number, required: true },
    responseBody: { type: Schema.Types.Mixed, required: true },
    createdAt: { type: String, required: true },
    expiresAt: { type: String, required: true },
  },
  { collection: 'idempotency_records', versionKey: false }
);

const OutboxEventSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    txId: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    aggregateType: { type: String, enum: ['Reservation', 'Waitlist', 'Restaurant'], required: true },
    aggregateId: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['PENDING', 'PUBLISHED', 'FAILED'], required: true, index: true },
    attempts: { type: Number, required: true, default: 0 },
    lastError: { type: String, default: null },
    createdAt: { type: String, required: true },
    publishedAt: { type: String, default: null },
  },
  { collection: 'outbox_events', versionKey: false }
);

const AuditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    txId: { type: String, required: true, index: true },
    attempt: { type: Number, required: true },
    action: { type: String, required: true },
    entityType: {
      type: String,
      enum: ['Reservation', 'Table', 'SlotLock', 'Waitlist', 'Restaurant'],
      required: true,
    },
    entityId: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    isolationLevel: { type: String, required: true },
    beforeState: { type: Schema.Types.Mixed, default: null },
    afterState: { type: Schema.Types.Mixed, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: String, required: true, index: true },
  },
  { collection: 'audit_logs', versionKey: false }
);

const WaitlistEntrySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    restaurantId: { type: String, required: true, index: true },
    guestName: { type: String, required: true },
    guestEmail: { type: String, required: true },
    guestPhone: { type: String, required: true },
    partySize: { type: Number, required: true, min: 1 },
    date: { type: String, required: true },
    preferredSlot: { type: String, required: true },
    notes: { type: String, default: '' },
    status: { type: String, enum: ['WAITING', 'PROMOTED', 'CANCELLED'], required: true, index: true },
    priorityScore: { type: Number, required: true },
    promotedReservationId: { type: String, default: null },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'waitlist_entries', versionKey: false }
);

const UserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, index: true, lowercase: true, trim: true },
    role: { type: String, enum: ['ADMIN', 'MANAGER', 'HOST'], required: true, default: 'ADMIN' },
    restaurantId: { type: String, default: null, index: true },
    restaurantIds: { type: [String], required: true, default: [] },
    passwordHash: { type: String, required: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'users', versionKey: false }
);

const ApiKeySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: String, required: true, index: true },
    channelName: {
      type: String,
      enum: ['Website', 'Zomato', 'EazyDiner', 'Google Reserve', 'WhatsApp'],
      required: true,
    },
    label: { type: String, required: true },
    keyPrefix: { type: String, required: true },
    keyHash: { type: String, required: true, unique: true, index: true },
    isActive: { type: Boolean, required: true, default: true },
    lastUsedAt: { type: String, default: null },
    totalBookings: { type: Number, required: true, default: 0 },
    createdBy: { type: String, required: true },
    createdAt: { type: String, required: true },
  },
  { collection: 'api_keys', versionKey: false }
);

const MenuItemSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    category: {
      type: String,
      enum: ['Starters', 'Mains', 'Breads & Rice', 'Drinks', 'Desserts'],
      required: true,
    },
    description: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    isVeg: { type: Boolean, required: true, default: true },
    isAvailable: { type: Boolean, required: true, default: true },
    prepMinutes: { type: Number, required: true, default: 12 },
    sortOrder: { type: Number, required: true, default: 0 },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'menu_items', versionKey: false }
);

const TableOrderSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    orderNumber: { type: String, required: true },
    restaurantId: { type: String, required: true, index: true },
    tableId: { type: String, required: true, index: true },
    tableCode: { type: String, required: true },
    reservationId: { type: String, default: null },
    guestName: { type: String, default: 'Walk-in Guest' },
    partySize: { type: Number, required: true, default: 2 },
    status: {
      type: String,
      enum: ['OPEN', 'BILL_REQUESTED', 'PAID', 'VOID'],
      required: true,
      index: true,
    },
    items: { type: [Schema.Types.Mixed], required: true, default: [] },
    subtotal: { type: Number, required: true, default: 0 },
    discountPercent: { type: Number, required: true, default: 0 },
    discountAmount: { type: Number, required: true, default: 0 },
    serviceChargePercent: { type: Number, required: true, default: 0 },
    serviceChargeAmount: { type: Number, required: true, default: 0 },
    cgstAmount: { type: Number, required: true, default: 0 },
    sgstAmount: { type: Number, required: true, default: 0 },
    grandTotal: { type: Number, required: true, default: 0 },
    paymentMethod: { type: String, enum: ['UPI', 'CARD', 'CASH', null], default: null },
    paidAt: { type: String, default: null },
    currentKotBatch: { type: Number, required: true, default: 0 },
    version: { type: Number, required: true, default: 1 },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'table_orders', versionKey: false }
);

const KitchenTicketSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    ticketNumber: { type: String, required: true },
    orderId: { type: String, required: true, index: true },
    restaurantId: { type: String, required: true, index: true },
    tableId: { type: String, required: true },
    tableCode: { type: String, required: true },
    batchNumber: { type: Number, required: true },
    status: {
      type: String,
      enum: ['NEW', 'PREPARING', 'READY', 'SERVED'],
      required: true,
      index: true,
    },
    items: { type: [Schema.Types.Mixed], required: true, default: [] },
    createdAt: { type: String, required: true },
    startedAt: { type: String, default: null },
    readyAt: { type: String, default: null },
    servedAt: { type: String, default: null },
  },
  { collection: 'kitchen_tickets', versionKey: false }
);

export const RestaurantModel =
  mongoose.models.Restaurant || mongoose.model('Restaurant', RestaurantSchema);
export const TableModel = mongoose.models.Table || mongoose.model('Table', TableSchema);
export const ReservationModel =
  mongoose.models.Reservation || mongoose.model('Reservation', ReservationSchema);
export const SlotLockModel = mongoose.models.SlotLock || mongoose.model('SlotLock', SlotLockSchema);
export const IdempotencyRecordModel =
  mongoose.models.IdempotencyRecord ||
  mongoose.model('IdempotencyRecord', IdempotencyRecordSchema);
export const OutboxEventModel =
  mongoose.models.OutboxEvent || mongoose.model('OutboxEvent', OutboxEventSchema);
export const AuditLogModel = mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema);
export const WaitlistEntryModel =
  mongoose.models.WaitlistEntry || mongoose.model('WaitlistEntry', WaitlistEntrySchema);
export const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
export const ApiKeyModel = mongoose.models.ApiKey || mongoose.model('ApiKey', ApiKeySchema);
export const MenuItemModel = mongoose.models.MenuItem || mongoose.model('MenuItem', MenuItemSchema);
export const TableOrderModel =
  mongoose.models.TableOrder || mongoose.model('TableOrder', TableOrderSchema);
export const KitchenTicketModel =
  mongoose.models.KitchenTicket || mongoose.model('KitchenTicket', KitchenTicketSchema);
