let authToken = null;
let onUnauthorizedCallback = null;
function setAuthToken(token) {
  authToken = token;
}
function getAuthToken() {
  return authToken;
}
function setOnUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}
class ApiClientError extends Error {
  status;
  code;
  details;
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
async function request(url, init) {
  const headers = {
    "Content-Type": "application/json",
    ...init?.headers || {}
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(url, {
    ...init,
    headers
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error || {};
    if (res.status === 401 && onUnauthorizedCallback && !url.includes("/api/auth/")) {
      onUnauthorizedCallback();
    }
    throw new ApiClientError(
      res.status,
      err.code || `HTTP_${res.status}`,
      err.message || `Request failed with status ${res.status}`,
      err.details || null
    );
  }
  return data;
}
const api = {
  getAuthStatus() {
    return request("/api/auth/status");
  },
  register(payload) {
    return request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  login(payload) {
    return request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  getMe() {
    return request("/api/auth/me");
  },
  getMyRestaurants() {
    return request("/api/my/restaurants");
  },
  createRestaurant(payload) {
    return request("/api/restaurants", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  getChannelKeys(restaurantId) {
    const query = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : "";
    return request(`/api/channels/keys${query}`);
  },
  createChannelKey(payload) {
    return request("/api/channels/keys", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  revokeChannelKey(id) {
    return request(
      `/api/channels/keys/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  },
  simulateChannelBooking(payload) {
    return request(
      "/api/channels/simulate",
      { method: "POST", body: JSON.stringify(payload) }
    );
  },
  getHealth() {
    return request("/api/health");
  },
  getRestaurants() {
    return request("/api/restaurants");
  },
  getAvailability(restaurantId, date) {
    return request(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/availability?date=${encodeURIComponent(date)}`
    );
  },
  updateRules(restaurantId, payload) {
    return request(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/rules`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },
  getReservations(filters) {
    const params = new URLSearchParams();
    if (filters?.restaurantId) params.set("restaurantId", filters.restaurantId);
    if (filters?.date) params.set("date", filters.date);
    if (filters?.status) params.set("status", filters.status);
    if (filters?.search?.trim()) params.set("search", filters.search.trim());
    return request(`/api/reservations?${params.toString()}`);
  },
  holdReservation(payload, idempotencyKey) {
    return request("/api/reservations/hold", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : void 0,
      body: JSON.stringify(payload)
    });
  },
  transitionReservation(id, action, expectedVersion, reason = "") {
    return request(`/api/reservations/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion, reason, actor: "Host Desk Console" })
    });
  },
  rescheduleReservation(id, payload) {
    return request(`/api/reservations/${encodeURIComponent(id)}/reschedule`, {
      method: "POST",
      body: JSON.stringify({ ...payload, actor: "Host Desk Console" })
    });
  },
  getWaitlist(restaurantId) {
    const query = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : "";
    return request(`/api/waitlist${query}`);
  },
  createWaitlist(payload) {
    return request("/api/waitlist", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  promoteWaitlist(id, tableId, slotTime) {
    return request(
      `/api/waitlist/${encodeURIComponent(id)}/promote`,
      { method: "POST", body: JSON.stringify({ tableId, slotTime }) }
    );
  },
  runBurstTest(payload) {
    return request("/api/concurrency/burst", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  getInvariants() {
    return request("/api/concurrency/invariants");
  },
  getAudit(limit = 80, outboxStatus, restaurantId) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (outboxStatus) params.set("outboxStatus", outboxStatus);
    if (restaurantId) params.set("restaurantId", restaurantId);
    return request(`/api/audit?${params.toString()}`);
  },
  flushOutbox() {
    return request("/api/outbox/flush", { method: "POST" });
  },
  sweepHolds() {
    return request("/api/maintenance/sweep-holds", {
      method: "POST"
    });
  },
  resetDemoState() {
    return request("/api/maintenance/reset", {
      method: "POST"
    });
  },
  // Public Zero-Login Guest Booking
  getPublicRestaurant(slug, date, partySize) {
    return request(
      `/api/public/restaurants/${encodeURIComponent(slug)}?date=${encodeURIComponent(
        date
      )}&partySize=${partySize}`
    );
  },
  createPublicBooking(slug, payload, idempotencyKey) {
    return request(`/api/public/restaurants/${encodeURIComponent(slug)}/book`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : void 0,
      body: JSON.stringify(payload)
    });
  },
  // Menu Management
  getMenu(restaurantId) {
    return request(
      `/api/menu?restaurantId=${encodeURIComponent(restaurantId)}`
    );
  },
  seedStarterMenu(restaurantId) {
    return request("/api/menu/seed", {
      method: "POST",
      body: JSON.stringify({ restaurantId })
    });
  },
  createMenuItem(payload) {
    return request("/api/menu", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  updateMenuItem(id, patch) {
    return request(`/api/menu/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch)
    });
  },
  deleteMenuItem(id) {
    return request(`/api/menu/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  },
  // POS Orders & GST Billing
  getOrders(restaurantId, status) {
    const params = new URLSearchParams({ restaurantId });
    if (status) params.set("status", status);
    return request(`/api/orders?${params.toString()}`);
  },
  openOrder(payload) {
    return request("/api/orders/open", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  addOrderItem(orderId, payload) {
    return request(
      `/api/orders/${encodeURIComponent(orderId)}/items`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },
  updateOrderItemQty(orderId, itemId, payload) {
    return request(
      `/api/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },
  sendOrderKot(orderId) {
    return request(
      `/api/orders/${encodeURIComponent(orderId)}/kot`,
      { method: "POST" }
    );
  },
  updateOrderCharges(orderId, payload) {
    return request(
      `/api/orders/${encodeURIComponent(orderId)}/charges`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },
  settleOrder(orderId, payload) {
    return request(
      `/api/orders/${encodeURIComponent(orderId)}/settle`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },
  // Live Kitchen Tickets (KOT)
  getKitchenTickets(restaurantId, includeServed = false) {
    const params = new URLSearchParams({
      restaurantId,
      includeServed: String(includeServed)
    });
    return request(`/api/kot?${params.toString()}`);
  },
  updateKotStatus(ticketId, status) {
    return request(
      `/api/kot/${encodeURIComponent(ticketId)}/status`,
      { method: "PATCH", body: JSON.stringify({ status }) }
    );
  },
  // Shift Report
  getShiftReport(restaurantId, date) {
    return request(
      `/api/reports/shift?restaurantId=${encodeURIComponent(restaurantId)}&date=${encodeURIComponent(
        date
      )}`
    );
  }
};
export {
  ApiClientError,
  api,
  getAuthToken,
  setAuthToken,
  setOnUnauthorized
};
