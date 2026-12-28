export type ReservationStatus =
  | 'HELD'
  | 'CONFIRMED'
  | 'SEATED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

export type TableZone = 'Main Dining' | 'Window' | 'Counter' | 'Private';

export type OutboxStatus = 'PENDING' | 'PUBLISHED' | 'FAILED';

export type WaitlistStatus = 'WAITING' | 'PROMOTED' | 'CANCELLED';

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

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  restaurantId: string | null;
  restaurantIds: string[];
  passwordHash: string; // scrypt salt:derivedHex — never serialized to clients
  createdAt: string;
  updatedAt: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  restaurantId: string | null;
  restaurantIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyRecord {
  id: string;
  restaurantId: string;
  channelName: Exclude<BookingSource, 'Walk-In' | 'Phone' | 'Booking Link'>;
  label: string;
  keyPrefix: string; // e.g. "rbk_a1b2c3..."
  keyHash: string; // SHA-256 hex digest — raw key never stored
  isActive: boolean;
  lastUsedAt: string | null;
  totalBookings: number;
  createdBy: string;
  createdAt: string;
}

export interface SafeApiKey {
  id: string;
  restaurantId: string;
  channelName: Exclude<BookingSource, 'Walk-In' | 'Phone' | 'Booking Link'>;
  label: string;
  keyPrefix: string;
  isActive: boolean;
  lastUsedAt: string | null;
  totalBookings: number;
  createdBy: string;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  ownerId?: string;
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
  date: string; // YYYY-MM-DD
  slotTime: string; // HH:mm
  slotStart: string; // ISO string
  slotEnd: string; // ISO string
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

export interface SlotLock {
  id: string;
  restaurantId: string;
  tableId: string;
  date: string;
  slotTime: string;
  reservationId: string;
  expiresAt: string | null; // null = permanent lock for confirmed/seated
  createdAt: string;
}

export interface IdempotencyRecord {
  key: string;
  requestHash: string;
  endpoint: string;
  responseStatus: number;
  responseBody: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
}

export interface OutboxEvent {
  id: string;
  txId: string;
  eventType:
    | 'reservation.held'
    | 'reservation.confirmed'
    | 'reservation.seated'
    | 'reservation.completed'
    | 'reservation.cancelled'
    | 'reservation.expired'
    | 'waitlist.added'
    | 'waitlist.promoted'
    | 'restaurant.rules_updated';
  aggregateType: 'Reservation' | 'Waitlist' | 'Restaurant';
  aggregateId: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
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
  entityType: 'Reservation' | 'Table' | 'SlotLock' | 'Waitlist' | 'Restaurant';
  entityId: string;
  actor: string;
  isolationLevel: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  createdAt: string;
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
  status: WaitlistStatus;
  priorityScore: number;
  promotedReservationId: string | null;
  createdAt: string;
  updatedAt: string;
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

export interface StoreSnapshot {
  restaurants: Restaurant[];
  tables: TableEntity[];
  reservations: Reservation[];
  slotLocks: SlotLock[];
  idempotencyRecords: IdempotencyRecord[];
  outboxEvents: OutboxEvent[];
  auditLogs: AuditLog[];
  waitlist: WaitlistEntry[];
  users: User[];
  apiKeys: ApiKeyRecord[];
  menuItems: MenuItem[];
  orders: TableOrder[];
  kitchenTickets: KitchenTicket[];
  metrics: {
    totalCommits: number;
    totalAborts: number;
    totalRetries: number;
    lockContentionEvents: number;
    lastCommitAt: string | null;
  };
}

export interface TransactionContext {
  txId: string;
  attempt: number;
  isolationLevel: string;

  findRestaurantById(id: string): Promise<Restaurant | null>;
  findRestaurantBySlug(slug: string): Promise<Restaurant | null>;
  insertRestaurant(restaurant: Restaurant): Promise<Restaurant>;
  updateRestaurant(id: string, patch: Partial<Restaurant>): Promise<Restaurant>;
  listRestaurants(): Promise<Restaurant[]>;
  listRestaurantsByIds(ids: string[]): Promise<Restaurant[]>;

  findTableById(id: string): Promise<TableEntity | null>;
  listTablesByRestaurant(restaurantId: string): Promise<TableEntity[]>;
  insertTable(table: TableEntity): Promise<TableEntity>;
  incrementTableVersion(id: string, expectedVersion: number): Promise<TableEntity>;

  findReservationById(id: string): Promise<Reservation | null>;
  findReservationByCode(code: string): Promise<Reservation | null>;
  listReservations(filters?: {
    restaurantId?: string;
    date?: string;
    status?: ReservationStatus;
    search?: string;
  }): Promise<Reservation[]>;
  insertReservation(res: Reservation): Promise<Reservation>;
  updateReservationWithOCC(
    id: string,
    expectedVersion: number,
    patch: Partial<Reservation>
  ): Promise<Reservation>;

  findSlotLock(tableId: string, date: string, slotTime: string): Promise<SlotLock | null>;
  listSlotLocks(restaurantId?: string, date?: string): Promise<SlotLock[]>;
  insertSlotLock(lock: SlotLock): Promise<SlotLock>;
  updateSlotLock(id: string, patch: Partial<SlotLock>): Promise<SlotLock>;
  deleteSlotLockByReservation(reservationId: string): Promise<number>;

  findIdempotencyRecord(key: string): Promise<IdempotencyRecord | null>;
  insertIdempotencyRecord(record: IdempotencyRecord): Promise<IdempotencyRecord>;
  deleteExpiredIdempotency(nowIso: string): Promise<number>;

  insertOutboxEvent(event: OutboxEvent): Promise<OutboxEvent>;
  listOutboxEvents(status?: OutboxStatus): Promise<OutboxEvent[]>;
  updateOutboxEvent(id: string, patch: Partial<OutboxEvent>): Promise<OutboxEvent>;

  insertAuditLog(log: AuditLog): Promise<AuditLog>;
  listAuditLogs(limit?: number): Promise<AuditLog[]>;

  findWaitlistById(id: string): Promise<WaitlistEntry | null>;
  listWaitlist(restaurantId?: string): Promise<WaitlistEntry[]>;
  insertWaitlist(entry: WaitlistEntry): Promise<WaitlistEntry>;
  updateWaitlist(id: string, patch: Partial<WaitlistEntry>): Promise<WaitlistEntry>;

  findUserByEmail(email: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  countUsers(restaurantId?: string): Promise<number>;
  insertUser(user: User): Promise<User>;
  addRestaurantToUser(userId: string, restaurantId: string): Promise<User>;

  listApiKeys(restaurantId: string): Promise<ApiKeyRecord[]>;
  findApiKeyById(id: string): Promise<ApiKeyRecord | null>;
  findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null>;
  insertApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord>;
  updateApiKey(id: string, patch: Partial<ApiKeyRecord>): Promise<ApiKeyRecord>;

  listMenuItems(restaurantId: string): Promise<MenuItem[]>;
  findMenuItemById(id: string): Promise<MenuItem | null>;
  insertMenuItem(item: MenuItem): Promise<MenuItem>;
  updateMenuItem(id: string, patch: Partial<MenuItem>): Promise<MenuItem>;
  deleteMenuItem(id: string): Promise<number>;

  listOrders(restaurantId: string, filters?: { status?: OrderStatus; date?: string }): Promise<TableOrder[]>;
  findOrderById(id: string): Promise<TableOrder | null>;
  findOpenOrderByTable(tableId: string): Promise<TableOrder | null>;
  insertOrder(order: TableOrder): Promise<TableOrder>;
  updateOrderWithOCC(id: string, expectedVersion: number, patch: Partial<TableOrder>): Promise<TableOrder>;

  listKitchenTickets(restaurantId: string, statuses?: KotStatus[]): Promise<KitchenTicket[]>;
  findKitchenTicketById(id: string): Promise<KitchenTicket | null>;
  insertKitchenTicket(ticket: KitchenTicket): Promise<KitchenTicket>;
  updateKitchenTicket(id: string, patch: Partial<KitchenTicket>): Promise<KitchenTicket>;
}

export interface DataStoreAdapter {
  init(): Promise<void>;
  getEngineStatus(): EngineStatus;
  runInTransaction<T>(
    label: string,
    fn: (tx: TransactionContext) => Promise<T>,
    options?: { simulateTransientOnce?: boolean; lockKeys?: string[] }
  ): Promise<{ result: T; txId: string; attempts: number; durationMs: number }>;
  readOnly<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T>;
  resetDemoState(): Promise<void>;
}
