import type {
  AuditLog,
  AuthSession,
  AuthUser,
  AvailabilityPayload,
  BookingSource,
  BurstTestReport,
  ChannelName,
  EngineStatus,
  InvariantReport,
  KitchenTicket,
  KotStatus,
  MenuCategory,
  MenuItem,
  OrderStatus,
  OutboxEvent,
  PaymentMethod,
  PublicRestaurantInfo,
  PublicSlotAvailability,
  Reservation,
  ReservationStatus,
  Restaurant,
  SafeApiKey,
  ShiftReport,
  SlotLock,
  TableEntity,
  TableOrder,
  WaitlistEntry,
} from '../types/domain';

// In-memory JWT storage only (never persisted to localStorage or sessionStorage)
let authToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setOnUnauthorized(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown> | null;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown> | null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error || {};
    if (res.status === 401 && onUnauthorizedCallback && !url.includes('/api/auth/')) {
      onUnauthorizedCallback();
    }
    throw new ApiClientError(
      res.status,
      err.code || `HTTP_${res.status}`,
      err.message || `Request failed with status ${res.status}`,
      err.details || null
    );
  }
  return data as T;
}

export const api = {
  getAuthStatus() {
    return request<{ hasUsers: boolean; userCount: number }>('/api/auth/status');
  },

  register(payload: { name: string; email: string; password: string }) {
    return request<AuthSession & { txId: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return request<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getMe() {
    return request<{
      user: AuthUser;
      restaurants: Restaurant[];
      restaurant: Restaurant | null;
      tokenClaims: {
        sub: string;
        role: string;
        restaurantId: string | null;
        restaurantIds: string[];
        iss: string;
        iat: number;
        exp: number;
      };
    }>('/api/auth/me');
  },

  getMyRestaurants() {
    return request<{ restaurants: Restaurant[] }>('/api/my/restaurants');
  },

  createRestaurant(payload: {
    name: string;
    cuisine: string;
    neighborhood: string;
    city: string;
    tableCount: number;
    maxPartySize: number;
    slotDurationMinutes: number;
    holdTtlSeconds: number;
    imagePreset: 'courtyard' | 'bistro' | 'counter';
    seedSampleBookings: boolean;
  }) {
    return request<{
      restaurant: Restaurant;
      tablesCreated: number;
      sampleBookingsCreated: number;
      user: AuthUser;
      token: string;
      expiresIn: string;
      txId: string;
    }>('/api/restaurants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getChannelKeys(restaurantId?: string) {
    const query = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : '';
    return request<{ keys: SafeApiKey[]; endpointPath: string }>(`/api/channels/keys${query}`);
  },

  createChannelKey(payload: { restaurantId?: string; channelName: ChannelName; label: string }) {
    return request<{ apiKey: SafeApiKey; rawKey: string; txId: string }>('/api/channels/keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  revokeChannelKey(id: string) {
    return request<{ apiKey: SafeApiKey; txId: string }>(
      `/api/channels/keys/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },

  simulateChannelBooking(payload: {
    restaurantId?: string;
    channelName: ChannelName;
    date: string;
    slotTime: string;
    partySize: number;
    guestName: string;
    guestEmail: string;
    guestPhone: string;
    autoConfirm: boolean;
  }) {
    return request<{ reservation: Reservation; source: ChannelName; txId: string }>(
      '/api/channels/simulate',
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  getHealth() {
    return request<{
      status: string;
      engine: EngineStatus;
      wsClients: number;
      invariantsHealthy: boolean;
      timestamp: string;
    }>('/api/health');
  },

  getRestaurants() {
    return request<{ restaurants: Restaurant[] }>('/api/restaurants');
  },

  getAvailability(restaurantId: string, date: string) {
    return request<AvailabilityPayload>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/availability?date=${encodeURIComponent(date)}`
    );
  },

  updateRules(
    restaurantId: string,
    payload: {
      holdTtlSeconds: number;
      maxPartySize: number;
      cancellationWindowMinutes: number;
      slotDurationMinutes: number;
    }
  ) {
    return request<{ restaurant: Restaurant; txId: string }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/rules`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },

  getReservations(filters?: {
    restaurantId?: string;
    date?: string;
    status?: ReservationStatus | '';
    search?: string;
  }) {
    const params = new URLSearchParams();
    if (filters?.restaurantId) params.set('restaurantId', filters.restaurantId);
    if (filters?.date) params.set('date', filters.date);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    return request<{
      reservations: Reservation[];
      tables: TableEntity[];
      restaurants: Restaurant[];
    }>(`/api/reservations?${params.toString()}`);
  },

  holdReservation(
    payload: {
      restaurantId: string;
      tableId: string;
      date: string;
      slotTime: string;
      partySize: number;
      guestName: string;
      guestEmail: string;
      guestPhone: string;
      notes?: string;
      source?: BookingSource;
      idempotencyKey?: string;
      simulateTransientFault?: boolean;
    },
    idempotencyKey?: string
  ) {
    return request<{
      reservation: Reservation;
      slotLock: SlotLock;
      replayed: boolean;
      txId: string;
      attempts: number;
      durationMs: number;
    }>('/api/reservations/hold', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  transitionReservation(
    id: string,
    action: 'confirm' | 'seat' | 'complete' | 'cancel',
    expectedVersion: number,
    reason = ''
  ) {
    return request<{
      reservation: Reservation;
      txId: string;
      attempts: number;
      durationMs: number;
    }>(`/api/reservations/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ expectedVersion, reason, actor: 'Host Desk Console' }),
    });
  },

  rescheduleReservation(
    id: string,
    payload: {
      expectedVersion: number;
      targetTableId: string;
      targetDate: string;
      targetSlotTime: string;
    }
  ) {
    return request<{
      reservation: Reservation;
      txId: string;
      attempts: number;
      durationMs: number;
    }>(`/api/reservations/${encodeURIComponent(id)}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, actor: 'Host Desk Console' }),
    });
  },

  getWaitlist(restaurantId?: string) {
    const query = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : '';
    return request<{ waitlist: WaitlistEntry[] }>(`/api/waitlist${query}`);
  },

  createWaitlist(payload: {
    restaurantId: string;
    guestName: string;
    guestEmail: string;
    guestPhone: string;
    partySize: number;
    date: string;
    preferredSlot: string;
    notes?: string;
  }) {
    return request<{ entry: WaitlistEntry; txId: string }>('/api/waitlist', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  promoteWaitlist(id: string, tableId: string, slotTime: string) {
    return request<{ entry: WaitlistEntry; reservation: Reservation; txId: string }>(
      `/api/waitlist/${encodeURIComponent(id)}/promote`,
      { method: 'POST', body: JSON.stringify({ tableId, slotTime }) }
    );
  },

  runBurstTest(payload: {
    restaurantId: string;
    tableId: string;
    date: string;
    slotTime: string;
    concurrency: number;
    scenario: 'race-condition' | 'idempotency-replay' | 'transient-retry';
    partySize: number;
  }) {
    return request<BurstTestReport>('/api/concurrency/burst', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getInvariants() {
    return request<InvariantReport>('/api/concurrency/invariants');
  },

  getAudit(limit = 80, outboxStatus?: string, restaurantId?: string) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (outboxStatus) params.set('outboxStatus', outboxStatus);
    if (restaurantId) params.set('restaurantId', restaurantId);
    return request<{
      engine: EngineStatus;
      auditLogs: AuditLog[];
      outboxEvents: OutboxEvent[];
      slotLocks: SlotLock[];
    }>(`/api/audit?${params.toString()}`);
  },

  flushOutbox() {
    return request<{ publishedCount: number }>('/api/outbox/flush', { method: 'POST' });
  },

  sweepHolds() {
    return request<{ expiredCount: number; txId: string }>('/api/maintenance/sweep-holds', {
      method: 'POST',
    });
  },

  resetDemoState() {
    return request<{ ok: boolean; engine: EngineStatus }>('/api/maintenance/reset', {
      method: 'POST',
    });
  },

  // Public Zero-Login Guest Booking
  getPublicRestaurant(slug: string, date: string, partySize: number) {
    return request<{
      restaurant: PublicRestaurantInfo;
      date: string;
      partySize: number;
      slots: PublicSlotAvailability[];
    }>(
      `/api/public/restaurants/${encodeURIComponent(slug)}?date=${encodeURIComponent(
        date
      )}&partySize=${partySize}`
    );
  },

  createPublicBooking(
    slug: string,
    payload: {
      date: string;
      slotTime: string;
      partySize: number;
      guestName: string;
      guestPhone: string;
      guestEmail?: string;
      notes?: string;
    },
    idempotencyKey?: string
  ) {
    return request<{
      confirmationCode: string;
      restaurantName: string;
      date: string;
      slotTime: string;
      partySize: number;
      guestName: string;
      tableCode: string;
      tableZone: string;
      replayed: boolean;
    }>(`/api/public/restaurants/${encodeURIComponent(slug)}/book`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  // Menu Management
  getMenu(restaurantId: string) {
    return request<{ items: MenuItem[] }>(
      `/api/menu?restaurantId=${encodeURIComponent(restaurantId)}`
    );
  },

  seedStarterMenu(restaurantId: string) {
    return request<{ items: MenuItem[] }>('/api/menu/seed', {
      method: 'POST',
      body: JSON.stringify({ restaurantId }),
    });
  },

  createMenuItem(payload: {
    restaurantId: string;
    name: string;
    category: MenuCategory;
    description?: string;
    price: number;
    isVeg: boolean;
    prepMinutes?: number;
  }) {
    return request<{ item: MenuItem }>('/api/menu', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateMenuItem(
    id: string,
    patch: Partial<{
      name: string;
      category: MenuCategory;
      description: string;
      price: number;
      isVeg: boolean;
      isAvailable: boolean;
      prepMinutes: number;
    }>
  ) {
    return request<{ item: MenuItem }>(`/api/menu/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteMenuItem(id: string) {
    return request<{ ok: boolean }>(`/api/menu/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // POS Orders & GST Billing
  getOrders(restaurantId: string, status?: OrderStatus) {
    const params = new URLSearchParams({ restaurantId });
    if (status) params.set('status', status);
    return request<{ orders: TableOrder[] }>(`/api/orders?${params.toString()}`);
  },

  openOrder(payload: {
    restaurantId: string;
    tableId: string;
    reservationId?: string | null;
    guestName?: string;
    partySize?: number;
  }) {
    return request<{ order: TableOrder; created: boolean; txId: string }>('/api/orders/open', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  addOrderItem(orderId: string, payload: { menuItemId: string; quantity?: number; note?: string }) {
    return request<{ order: TableOrder; txId: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/items`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  updateOrderItemQty(orderId: string, itemId: string, payload: { quantity: number; note?: string }) {
    return request<{ order: TableOrder; txId: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },

  sendOrderKot(orderId: string) {
    return request<{ order: TableOrder; ticket: KitchenTicket; txId: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/kot`,
      { method: 'POST' }
    );
  },

  updateOrderCharges(
    orderId: string,
    payload: {
      expectedVersion: number;
      discountPercent: number;
      serviceChargePercent: number;
      markBillRequested?: boolean;
    }
  ) {
    return request<{ order: TableOrder; txId: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/charges`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },

  settleOrder(
    orderId: string,
    payload: { expectedVersion: number; paymentMethod: PaymentMethod }
  ) {
    return request<{ order: TableOrder; completedReservationId: string | null; txId: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/settle`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  // Live Kitchen Tickets (KOT)
  getKitchenTickets(restaurantId: string, includeServed = false) {
    const params = new URLSearchParams({
      restaurantId,
      includeServed: String(includeServed),
    });
    return request<{ tickets: KitchenTicket[] }>(`/api/kot?${params.toString()}`);
  },

  updateKotStatus(ticketId: string, status: KotStatus) {
    return request<{ ticket: KitchenTicket; txId: string }>(
      `/api/kot/${encodeURIComponent(ticketId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    );
  },

  // Shift Report
  getShiftReport(restaurantId: string, date: string) {
    return request<ShiftReport>(
      `/api/reports/shift?restaurantId=${encodeURIComponent(restaurantId)}&date=${encodeURIComponent(
        date
      )}`
    );
  },
};
