export type ReservationStatus =
  | 'HELD'
  | 'CONFIRMED'
  | 'SEATED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

export type TableZone = 'Main Dining' | 'Window' | 'Counter' | 'Private';

export type UserRole = 'ADMIN' | 'MANAGER' | 'HOST';

export type BookingSource =
  | 'Walk-In'
  | 'Phone'
  | 'Booking Link'
  | 'Website'
  | 'Zomato'
  | 'EazyDiner'
  | 'Google Reserve'
  | 'WhatsApp';

export type ChannelName = Exclude<BookingSource, 'Walk-In' | 'Phone' | 'Booking Link'>;

export type MenuCategory = 'Starters' | 'Mains' | 'Breads & Rice' | 'Drinks' | 'Desserts';
export type OrderStatus = 'OPEN' | 'BILL_REQUESTED' | 'PAID' | 'VOID';
export type KotStatus = 'NEW' | 'PREPARING' | 'READY' | 'SERVED';
export type PaymentMethod = 'UPI' | 'CARD' | 'CASH';

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  category: MenuCategory;
  description: string;
  price: number;
  isVeg: boolean;
  isAvailable: boolean;
  prepMinutes: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  isVeg: boolean;
  note: string;
  kotSent: boolean;
  kotBatch: number;
  createdAt: string;
}

export interface TableOrder {
  id: string;
  orderNumber: string;
  restaurantId: string;
  tableId: string;
  tableCode: string;
  reservationId: string | null;
  guestName: string;
  partySize: number;
  status: OrderStatus;
  items: OrderItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  serviceChargePercent: number;
  serviceChargeAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  grandTotal: number;
  paymentMethod: PaymentMethod | null;
  paidAt: string | null;
  currentKotBatch: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface KitchenTicket {
  id: string;
  ticketNumber: string;
  orderId: string;
  restaurantId: string;
  tableId: string;
  tableCode: string;
  batchNumber: number;
  status: KotStatus;
  items: Array<{
    menuItemId: string;
    name: string;
    quantity: number;
    isVeg: boolean;
    note: string;
  }>;
  createdAt: string;
  startedAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
}

export interface PublicRestaurantInfo {
  slug: string;
  name: string;
  cuisine: string;
  neighborhood: string;
  city: string;
  imageUrl: string;
  maxPartySize: number;
  slotDurationMinutes: number;
}

export interface PublicSlotAvailability {
  slotTime: string;
  available: boolean;
  openTables: number;
}

export interface ShiftReport {
  date: string;
  totalRevenue: number;
  pendingBillValue: number;
  paidBillCount: number;
  openTableCount: number;
  avgCheck: number;
  totalGst: number;
  totalDiscounts: number;
  activeCovers: number;
  activeKots: number;
  totalBookings: number;
  paymentSplit: Record<PaymentMethod, number>;
  topDishes: Array<{ name: string; qty: number; revenue: number; isVeg: boolean }>;
  bookingSources: Array<{ source: string; count: number }>;
  recentBills: TableOrder[];
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  restaurantId: string | null;
  restaurantIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SafeApiKey {
  id: string;
  restaurantId: string;
  channelName: ChannelName;
  label: string;
  keyPrefix: string;
  isActive: boolean;
  lastUsedAt: string | null;
  totalBookings: number;
  createdBy: string;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  expiresIn: string;
  user: AuthUser;
}

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  cuisine: string;
  neighborhood: string;
  city: string;
  imageUrl: string;
  timezone: string;
  slotDurationMinutes: number;
  holdTtlSeconds: number;
  maxPartySize: number;
  cancellationWindowMinutes: number;
  openSlots: string[];
  updatedAt: string;
}

export interface TableEntity {
  id: string;
  restaurantId: string;
  code: string;
  label: string;
  zone: TableZone;
  minCapacity: number;
  capacity: number;
  isActive: boolean;
  version: number;
  updatedAt: string;
}

export interface Reservation {
  id: string;
  confirmationCode: string;
  restaurantId: string;
  tableId: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  partySize: number;
  date: string;
  slotTime: string;
  slotStart: string;
  slotEnd: string;
  status: ReservationStatus;
  source: BookingSource;
  notes: string;
  idempotencyKey: string;
  holdExpiresAt: string | null;
  confirmedAt: string | null;
  seatedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  txId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SlotCell {
  slotTime: string;
  state: 'AVAILABLE' | ReservationStatus;
  lockId: string | null;
  expiresAt: string | null;
  reservation: Reservation | null;
}

export interface TableMatrixRow {
  table: TableEntity;
  slots: SlotCell[];
}

export interface AvailabilityPayload {
  restaurant: Restaurant;
  date: string;
  tables: TableEntity[];
  slotMatrix: TableMatrixRow[];
}

export interface SlotLock {
  id: string;
  restaurantId: string;
  tableId: string;
  date: string;
  slotTime: string;
  reservationId: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface OutboxEvent {
  id: string;
  txId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  publishedAt: string | null;
}

export interface AuditLog {
  id: string;
  txId: string;
  attempt: number;
  action: string;
  entityType: string;
  entityId: string;
  actor: string;
  isolationLevel: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface EngineStatus {
  mode: 'mongodb-replica-set' | 'embedded-wal-acid';
  label: string;
  isolationLevel: string;
  writeConcern: string;
  walPersisted: boolean;
  totalCommits: number;
  totalAborts: number;
  totalRetries: number;
  activeTransactions: number;
  lockContentionEvents: number;
  lastCommitAt: string | null;
}

export interface WaitlistEntry {
  id: string;
  restaurantId: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  partySize: number;
  date: string;
  preferredSlot: string;
  notes: string;
  status: 'WAITING' | 'PROMOTED' | 'CANCELLED';
  priorityScore: number;
  promotedReservationId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BurstAttemptResult {
  index: number;
  statusCode: number;
  outcome: 'CREATED' | 'IDEMPOTENT_REPLAY' | 'CONFLICT_LOCKED' | 'ERROR';
  message: string;
  txId: string | null;
  attempts: number;
  durationMs: number;
  confirmationCode: string | null;
  idempotencyKey: string;
}

export interface BurstTestReport {
  runId: string;
  scenario: 'race-condition' | 'idempotency-replay' | 'transient-retry';
  concurrency: number;
  tableId: string;
  date: string;
  slotTime: string;
  totalDurationMs: number;
  summary: {
    winners: number;
    replays: number;
    conflicts: number;
    errors: number;
    maxAttempts: number;
    invariantPassed: boolean;
    invariantNote: string;
  };
  results: BurstAttemptResult[];
}

export interface InvariantReport {
  healthy: boolean;
  checkedAt: string;
  totals: {
    reservations: number;
    activeReservations: number;
    slotLocks: number;
  };
  checks: Array<{
    name: string;
    passed: boolean;
    detail: string;
  }>;
}
