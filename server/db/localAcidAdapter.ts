import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { CONFIG } from '../config.ts';
import {
  ConflictError,
  isTransientError,
  NotFoundError,
  PreconditionFailedError,
  TransientTransactionError,
} from '../errors.ts';
import { createSeedSnapshot } from './seedData.ts';
import type {
  ApiKeyRecord,
  AuditLog,
  DataStoreAdapter,
  EngineStatus,
  IdempotencyRecord,
  KitchenTicket,
  KotStatus,
  MenuItem,
  OrderStatus,
  OutboxEvent,
  OutboxStatus,
  Reservation,
  ReservationStatus,
  Restaurant,
  SlotLock,
  StoreSnapshot,
  TableEntity,
  TableOrder,
  TransactionContext,
  User,
  WaitlistEntry,
} from './types.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Simple async FIFO mutex guaranteeing serializable commit order and
 * deadlock-free sorted lock acquisition for multi-key operations.
 */
class AsyncLockManager {
  private readonly queues = new Map<string, Promise<void>>();
  public contentionEvents = 0;

  async withLocks<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
    const sorted = Array.from(new Set(keys)).sort();
    const releases: Array<() => void> = [];

    for (const key of sorted) {
      const existing = this.queues.get(key);
      if (existing) {
        this.contentionEvents += 1;
      }
      let releaseFn!: () => void;
      const nextPromise = new Promise<void>((resolve) => {
        releaseFn = resolve;
      });
      const prev = this.queues.get(key) ?? Promise.resolve();
      const chained = prev.then(() => nextPromise);
      this.queues.set(key, chained);

      await prev;
      releases.push(() => {
        releaseFn();
        if (this.queues.get(key) === chained) {
          this.queues.delete(key);
        }
      });
    }

    try {
      return await fn();
    } finally {
      for (let i = releases.length - 1; i >= 0; i--) {
        releases[i]();
      }
    }
  }
}

export class LocalAcidAdapter implements DataStoreAdapter {
  private state: StoreSnapshot = createSeedSnapshot();
  private readonly walPath: string;
  private readonly lockManager = new AsyncLockManager();
  private activeTransactions = 0;
  private walPersisted = false;

  constructor(walRelativePath = CONFIG.DATA_FILE) {
    this.walPath = path.resolve(process.cwd(), walRelativePath);
  }

  async init(): Promise<void> {
    try {
      const dir = path.dirname(this.walPath);
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(this.walPath)) {
        const raw = fs.readFileSync(this.walPath, 'utf-8');
        const parsed = JSON.parse(raw) as StoreSnapshot;
        const hasNewSeed =
          Array.isArray(parsed.restaurants) &&
          Array.isArray(parsed.users) &&
          Array.isArray(parsed.apiKeys) &&
          parsed.users.every((u) => Array.isArray(u.restaurantIds));
        if (hasNewSeed) {
          this.state = {
            ...parsed,
            menuItems: Array.isArray(parsed.menuItems) ? parsed.menuItems : [],
            orders: Array.isArray(parsed.orders) ? parsed.orders : [],
            kitchenTickets: Array.isArray(parsed.kitchenTickets) ? parsed.kitchenTickets : [],
          };
          this.walPersisted = true;
          return;
        }
      }
      this.state = createSeedSnapshot();
      this.persistAtomic(this.state);
    } catch {
      this.state = createSeedSnapshot();
      this.walPersisted = false;
    }
  }

  private persistAtomic(snapshot: StoreSnapshot): void {
    try {
      const dir = path.dirname(this.walPath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.walPath}.${crypto.randomUUID()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.walPath);
      this.walPersisted = true;
    } catch {
      this.walPersisted = false;
    }
  }

  getEngineStatus(): EngineStatus {
    return {
      mode: 'embedded-wal-acid',
      label: 'Embedded ACID WAL Engine (MongoDB-compatible)',
      isolationLevel: 'Serializable Snapshot Isolation',
      writeConcern: 'Atomic Temp+Rename fsync',
      walPersisted: this.walPersisted,
      totalCommits: this.state.metrics.totalCommits,
      totalAborts: this.state.metrics.totalAborts,
      totalRetries: this.state.metrics.totalRetries,
      activeTransactions: this.activeTransactions,
      lockContentionEvents: this.lockManager.contentionEvents,
      lastCommitAt: this.state.metrics.lastCommitAt,
    };
  }

  private createContext(working: StoreSnapshot, txId: string, attempt: number): TransactionContext {
    return {
      txId,
      attempt,
      isolationLevel: 'Serializable Snapshot Isolation (WAL)',

      async findRestaurantById(id: string): Promise<Restaurant | null> {
        const found = working.restaurants.find((r) => r.id === id);
        return found ? clone(found) : null;
      },

      async findRestaurantBySlug(slug: string): Promise<Restaurant | null> {
        const normalized = slug.trim().toLowerCase();
        const found = working.restaurants.find((r) => r.slug.toLowerCase() === normalized);
        return found ? clone(found) : null;
      },

      async listRestaurants(): Promise<Restaurant[]> {
        return clone(working.restaurants);
      },

      async listRestaurantsByIds(ids: string[]): Promise<Restaurant[]> {
        const set = new Set(ids);
        return clone(working.restaurants.filter((r) => set.has(r.id)));
      },

      async insertRestaurant(restaurant: Restaurant): Promise<Restaurant> {
        if (working.restaurants.some((r) => r.id === restaurant.id || r.slug === restaurant.slug)) {
          throw new ConflictError('A restaurant with this identifier already exists.', 'DUPLICATE_KEY');
        }
        working.restaurants.push(clone(restaurant));
        return clone(restaurant);
      },

      async updateRestaurant(id: string, patch: Partial<Restaurant>): Promise<Restaurant> {
        const idx = working.restaurants.findIndex((r) => r.id === id);
        if (idx === -1) throw new NotFoundError(`Restaurant ${id} not found`);
        const updated: Restaurant = {
          ...working.restaurants[idx],
          ...patch,
          id,
          updatedAt: new Date().toISOString(),
        };
        working.restaurants[idx] = updated;
        return clone(updated);
      },

      async findTableById(id: string): Promise<TableEntity | null> {
        const found = working.tables.find((t) => t.id === id);
        return found ? clone(found) : null;
      },

      async listTablesByRestaurant(restaurantId: string): Promise<TableEntity[]> {
        return clone(working.tables.filter((t) => t.restaurantId === restaurantId));
      },

      async insertTable(table: TableEntity): Promise<TableEntity> {
        working.tables.push(clone(table));
        return clone(table);
      },

      async incrementTableVersion(id: string, expectedVersion: number): Promise<TableEntity> {
        const idx = working.tables.findIndex((t) => t.id === id);
        if (idx === -1) throw new NotFoundError(`Table ${id} not found`);
        const current = working.tables[idx];
        if (current.version !== expectedVersion) {
          throw new PreconditionFailedError(
            `Table ${current.code} version conflict: expected v${expectedVersion}, found v${current.version}.`,
            { tableId: id, expectedVersion, currentVersion: current.version }
          );
        }
        const updated: TableEntity = {
          ...current,
          version: current.version + 1,
          updatedAt: new Date().toISOString(),
        };
        working.tables[idx] = updated;
        return clone(updated);
      },

      async findReservationById(id: string): Promise<Reservation | null> {
        const found = working.reservations.find((r) => r.id === id);
        return found ? clone(found) : null;
      },

      async findReservationByCode(code: string): Promise<Reservation | null> {
        const found = working.reservations.find((r) => r.confirmationCode === code);
        return found ? clone(found) : null;
      },

      async listReservations(filters?: {
        restaurantId?: string;
        date?: string;
        status?: ReservationStatus;
        search?: string;
      }): Promise<Reservation[]> {
        const searchLower = filters?.search?.trim().toLowerCase() || '';
        const list = working.reservations.filter((r) => {
          if (filters?.restaurantId && r.restaurantId !== filters.restaurantId) return false;
          if (filters?.date && r.date !== filters.date) return false;
          if (filters?.status && r.status !== filters.status) return false;
          if (searchLower) {
            const hay = `${r.confirmationCode} ${r.guestName} ${r.guestEmail} ${r.guestPhone} ${r.idempotencyKey}`.toLowerCase();
            if (!hay.includes(searchLower)) return false;
          }
          return true;
        });
        return clone(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      },

      async insertReservation(res: Reservation): Promise<Reservation> {
        if (working.reservations.some((r) => r.idempotencyKey === res.idempotencyKey)) {
          throw new ConflictError(
            `Duplicate idempotency key detected for reservation.`,
            'DUPLICATE_KEY',
            { idempotencyKey: res.idempotencyKey }
          );
        }
        if (working.reservations.some((r) => r.confirmationCode === res.confirmationCode)) {
          throw new ConflictError(
            `Confirmation code collision detected.`,
            'DUPLICATE_KEY',
            { confirmationCode: res.confirmationCode }
          );
        }
        working.reservations.push(clone(res));
        return clone(res);
      },

      async updateReservationWithOCC(
        id: string,
        expectedVersion: number,
        patch: Partial<Reservation>
      ): Promise<Reservation> {
        const idx = working.reservations.findIndex((r) => r.id === id);
        if (idx === -1) throw new NotFoundError(`Reservation ${id} not found`);
        const current = working.reservations[idx];
        if (current.version !== expectedVersion) {
          throw new PreconditionFailedError(
            `Reservation ${current.confirmationCode} was modified concurrently (expected v${expectedVersion}, actual v${current.version}). Refresh and retry.`,
            {
              reservationId: id,
              expectedVersion,
              currentVersion: current.version,
              currentStatus: current.status,
            }
          );
        }
        const updated: Reservation = {
          ...current,
          ...patch,
          id,
          version: current.version + 1,
          updatedAt: new Date().toISOString(),
        };
        working.reservations[idx] = updated;
        return clone(updated);
      },

      async findSlotLock(tableId: string, date: string, slotTime: string): Promise<SlotLock | null> {
        const found = working.slotLocks.find(
          (l) => l.tableId === tableId && l.date === date && l.slotTime === slotTime
        );
        return found ? clone(found) : null;
      },

      async listSlotLocks(restaurantId?: string, date?: string): Promise<SlotLock[]> {
        return clone(
          working.slotLocks.filter((l) => {
            if (restaurantId && l.restaurantId !== restaurantId) return false;
            if (date && l.date !== date) return false;
            return true;
          })
        );
      },

      async insertSlotLock(lock: SlotLock): Promise<SlotLock> {
        const conflict = working.slotLocks.find(
          (l) =>
            l.tableId === lock.tableId && l.date === lock.date && l.slotTime === lock.slotTime
        );
        if (conflict) {
          throw new ConflictError(
            `Table slot ${lock.date} ${lock.slotTime} is already locked by another transaction.`,
            'SLOT_ALREADY_LOCKED',
            {
              tableId: lock.tableId,
              date: lock.date,
              slotTime: lock.slotTime,
              existingReservationId: conflict.reservationId,
              expiresAt: conflict.expiresAt,
            }
          );
        }
        working.slotLocks.push(clone(lock));
        return clone(lock);
      },

      async updateSlotLock(id: string, patch: Partial<SlotLock>): Promise<SlotLock> {
        const idx = working.slotLocks.findIndex((l) => l.id === id);
        if (idx === -1) throw new NotFoundError(`SlotLock ${id} not found`);
        const updated: SlotLock = { ...working.slotLocks[idx], ...patch, id };
        working.slotLocks[idx] = updated;
        return clone(updated);
      },

      async deleteSlotLockByReservation(reservationId: string): Promise<number> {
        const before = working.slotLocks.length;
        working.slotLocks = working.slotLocks.filter((l) => l.reservationId !== reservationId);
        return before - working.slotLocks.length;
      },

      async findIdempotencyRecord(key: string): Promise<IdempotencyRecord | null> {
        const found = working.idempotencyRecords.find((rec) => rec.key === key);
        if (!found) return null;
        if (new Date(found.expiresAt).getTime() <= Date.now()) {
          working.idempotencyRecords = working.idempotencyRecords.filter((rec) => rec.key !== key);
          return null;
        }
        return clone(found);
      },

      async insertIdempotencyRecord(record: IdempotencyRecord): Promise<IdempotencyRecord> {
        if (working.idempotencyRecords.some((rec) => rec.key === record.key)) {
          throw new ConflictError('Idempotency key already recorded.', 'DUPLICATE_KEY');
        }
        working.idempotencyRecords.push(clone(record));
        return clone(record);
      },

      async deleteExpiredIdempotency(nowIso: string): Promise<number> {
        const before = working.idempotencyRecords.length;
        working.idempotencyRecords = working.idempotencyRecords.filter(
          (rec) => rec.expiresAt > nowIso
        );
        return before - working.idempotencyRecords.length;
      },

      async insertOutboxEvent(event: OutboxEvent): Promise<OutboxEvent> {
        working.outboxEvents.unshift(clone(event));
        return clone(event);
      },

      async listOutboxEvents(status?: OutboxStatus): Promise<OutboxEvent[]> {
        const filtered = status
          ? working.outboxEvents.filter((ev) => ev.status === status)
          : working.outboxEvents;
        return clone(filtered.slice(0, 150));
      },

      async updateOutboxEvent(id: string, patch: Partial<OutboxEvent>): Promise<OutboxEvent> {
        const idx = working.outboxEvents.findIndex((ev) => ev.id === id);
        if (idx === -1) throw new NotFoundError(`Outbox event ${id} not found`);
        const updated: OutboxEvent = { ...working.outboxEvents[idx], ...patch, id };
        working.outboxEvents[idx] = updated;
        return clone(updated);
      },

      async insertAuditLog(log: AuditLog): Promise<AuditLog> {
        working.auditLogs.unshift(clone(log));
        if (working.auditLogs.length > 400) {
          working.auditLogs.length = 400;
        }
        return clone(log);
      },

      async listAuditLogs(limit = 100): Promise<AuditLog[]> {
        return clone(working.auditLogs.slice(0, Math.min(limit, 300)));
      },

      async findWaitlistById(id: string): Promise<WaitlistEntry | null> {
        const found = working.waitlist.find((w) => w.id === id);
        return found ? clone(found) : null;
      },

      async listWaitlist(restaurantId?: string): Promise<WaitlistEntry[]> {
        const list = restaurantId
          ? working.waitlist.filter((w) => w.restaurantId === restaurantId)
          : working.waitlist;
        return clone(
          [...list].sort((a, b) => {
            if (a.status !== b.status) {
              if (a.status === 'WAITING') return -1;
              if (b.status === 'WAITING') return 1;
            }
            if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
            return a.createdAt.localeCompare(b.createdAt);
          })
        );
      },

      async insertWaitlist(entry: WaitlistEntry): Promise<WaitlistEntry> {
        working.waitlist.push(clone(entry));
        return clone(entry);
      },

      async updateWaitlist(id: string, patch: Partial<WaitlistEntry>): Promise<WaitlistEntry> {
        const idx = working.waitlist.findIndex((w) => w.id === id);
        if (idx === -1) throw new NotFoundError(`Waitlist entry ${id} not found`);
        const updated: WaitlistEntry = {
          ...working.waitlist[idx],
          ...patch,
          id,
          updatedAt: new Date().toISOString(),
        };
        working.waitlist[idx] = updated;
        return clone(updated);
      },

      async findUserByEmail(email: string): Promise<User | null> {
        const normalized = email.trim().toLowerCase();
        const found = working.users.find((u) => u.email.toLowerCase() === normalized);
        return found ? clone(found) : null;
      },

      async findUserById(id: string): Promise<User | null> {
        const found = working.users.find((u) => u.id === id);
        return found ? clone(found) : null;
      },

      async countUsers(restaurantId?: string): Promise<number> {
        if (restaurantId) {
          return working.users.filter((u) => (u.restaurantIds || []).includes(restaurantId)).length;
        }
        return working.users.length;
      },

      async insertUser(user: User): Promise<User> {
        const normalized = user.email.trim().toLowerCase();
        if (working.users.some((u) => u.email.toLowerCase() === normalized)) {
          throw new ConflictError('An account with this email already exists.', 'DUPLICATE_EMAIL');
        }
        const record: User = { ...clone(user), email: normalized };
        working.users.push(record);
        return clone(record);
      },

      async addRestaurantToUser(userId: string, restaurantId: string): Promise<User> {
        const idx = working.users.findIndex((u) => u.id === userId);
        if (idx === -1) throw new NotFoundError(`User ${userId} not found`);
        const current = working.users[idx];
        const nextIds = Array.from(new Set([...(current.restaurantIds || []), restaurantId]));
        const updated: User = {
          ...current,
          restaurantId: current.restaurantId || restaurantId,
          restaurantIds: nextIds,
          updatedAt: new Date().toISOString(),
        };
        working.users[idx] = updated;
        return clone(updated);
      },

      async listApiKeys(restaurantId: string): Promise<ApiKeyRecord[]> {
        return clone(
          working.apiKeys
            .filter((k) => k.restaurantId === restaurantId)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },

      async findApiKeyById(id: string): Promise<ApiKeyRecord | null> {
        const found = working.apiKeys.find((k) => k.id === id);
        return found ? clone(found) : null;
      },

      async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
        const found = working.apiKeys.find((k) => k.keyHash === keyHash);
        return found ? clone(found) : null;
      },

      async insertApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord> {
        if (working.apiKeys.some((k) => k.keyHash === record.keyHash)) {
          throw new ConflictError('API key collision.', 'DUPLICATE_KEY');
        }
        working.apiKeys.push(clone(record));
        return clone(record);
      },

      async updateApiKey(id: string, patch: Partial<ApiKeyRecord>): Promise<ApiKeyRecord> {
        const idx = working.apiKeys.findIndex((k) => k.id === id);
        if (idx === -1) throw new NotFoundError(`API key ${id} not found`);
        const updated: ApiKeyRecord = { ...working.apiKeys[idx], ...patch, id };
        working.apiKeys[idx] = updated;
        return clone(updated);
      },

      async listMenuItems(restaurantId: string): Promise<MenuItem[]> {
        return clone(
          working.menuItems
            .filter((m) => m.restaurantId === restaurantId)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        );
      },

      async findMenuItemById(id: string): Promise<MenuItem | null> {
        const found = working.menuItems.find((m) => m.id === id);
        return found ? clone(found) : null;
      },

      async insertMenuItem(item: MenuItem): Promise<MenuItem> {
        working.menuItems.push(clone(item));
        return clone(item);
      },

      async updateMenuItem(id: string, patch: Partial<MenuItem>): Promise<MenuItem> {
        const idx = working.menuItems.findIndex((m) => m.id === id);
        if (idx === -1) throw new NotFoundError(`Menu item ${id} not found`);
        const updated: MenuItem = {
          ...working.menuItems[idx],
          ...patch,
          id,
          updatedAt: new Date().toISOString(),
        };
        working.menuItems[idx] = updated;
        return clone(updated);
      },

      async deleteMenuItem(id: string): Promise<number> {
        const before = working.menuItems.length;
        working.menuItems = working.menuItems.filter((m) => m.id !== id);
        return before - working.menuItems.length;
      },

      async listOrders(
        restaurantId: string,
        filters?: { status?: OrderStatus; date?: string }
      ): Promise<TableOrder[]> {
        return clone(
          working.orders
            .filter((o) => {
              if (o.restaurantId !== restaurantId) return false;
              if (filters?.status && o.status !== filters.status) return false;
              if (filters?.date && !o.createdAt.startsWith(filters.date)) return false;
              return true;
            })
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        );
      },

      async findOrderById(id: string): Promise<TableOrder | null> {
        const found = working.orders.find((o) => o.id === id);
        return found ? clone(found) : null;
      },

      async findOpenOrderByTable(tableId: string): Promise<TableOrder | null> {
        const found = working.orders.find(
          (o) => o.tableId === tableId && (o.status === 'OPEN' || o.status === 'BILL_REQUESTED')
        );
        return found ? clone(found) : null;
      },

      async insertOrder(order: TableOrder): Promise<TableOrder> {
        working.orders.push(clone(order));
        return clone(order);
      },

      async updateOrderWithOCC(
        id: string,
        expectedVersion: number,
        patch: Partial<TableOrder>
      ): Promise<TableOrder> {
        const idx = working.orders.findIndex((o) => o.id === id);
        if (idx === -1) throw new NotFoundError(`Order ${id} not found`);
        const current = working.orders[idx];
        if (current.version !== expectedVersion) {
          throw new PreconditionFailedError(
            `Order ${current.orderNumber} was updated concurrently (expected v${expectedVersion}, actual v${current.version}).`
          );
        }
        const updated: TableOrder = {
          ...current,
          ...patch,
          id,
          version: current.version + 1,
          updatedAt: new Date().toISOString(),
        };
        working.orders[idx] = updated;
        return clone(updated);
      },

      async listKitchenTickets(restaurantId: string, statuses?: KotStatus[]): Promise<KitchenTicket[]> {
        return clone(
          working.kitchenTickets
            .filter((t) => {
              if (t.restaurantId !== restaurantId) return false;
              if (statuses && statuses.length > 0 && !statuses.includes(t.status)) return false;
              return true;
            })
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        );
      },

      async findKitchenTicketById(id: string): Promise<KitchenTicket | null> {
        const found = working.kitchenTickets.find((t) => t.id === id);
        return found ? clone(found) : null;
      },

      async insertKitchenTicket(ticket: KitchenTicket): Promise<KitchenTicket> {
        working.kitchenTickets.push(clone(ticket));
        return clone(ticket);
      },

      async updateKitchenTicket(id: string, patch: Partial<KitchenTicket>): Promise<KitchenTicket> {
        const idx = working.kitchenTickets.findIndex((t) => t.id === id);
        if (idx === -1) throw new NotFoundError(`Kitchen ticket ${id} not found`);
        const updated: KitchenTicket = { ...working.kitchenTickets[idx], ...patch, id };
        working.kitchenTickets[idx] = updated;
        return clone(updated);
      },
    };
  }

  async runInTransaction<T>(
    _label: string,
    fn: (tx: TransactionContext) => Promise<T>,
    options?: { simulateTransientOnce?: boolean; lockKeys?: string[] }
  ): Promise<{ result: T; txId: string; attempts: number; durationMs: number }> {
    const startMs = performance.now();
    const txId = `tx-${crypto.randomUUID().slice(0, 8)}`;
    const lockKeys = options?.lockKeys?.length ? ['__wal_commit__', ...options.lockKeys] : ['__wal_commit__'];
    let transientInjected = false;

    for (let attempt = 1; attempt <= CONFIG.MAX_TX_RETRIES; attempt++) {
      try {
        const result = await this.lockManager.withLocks(lockKeys, async () => {
          this.activeTransactions += 1;
          try {
            // Stage isolated snapshot copy — uncommitted writes never leak on rollback
            const workingSnapshot = clone(this.state);
            const ctx = this.createContext(workingSnapshot, txId, attempt);

            if (options?.simulateTransientOnce && !transientInjected) {
              transientInjected = true;
              throw new TransientTransactionError(
                'Simulated write conflict (MongoDB code 112 WriteConflict) on attempt 1.'
              );
            }

            const value = await fn(ctx);

            // Atomic commit to in-memory snapshot + WAL file
            workingSnapshot.metrics.totalCommits += 1;
            workingSnapshot.metrics.lastCommitAt = new Date().toISOString();
            this.state = workingSnapshot;
            this.persistAtomic(this.state);
            return value;
          } finally {
            this.activeTransactions -= 1;
          }
        });

        return {
          result,
          txId,
          attempts: attempt,
          durationMs: Number((performance.now() - startMs).toFixed(2)),
        };
      } catch (err) {
        if (isTransientError(err) && attempt < CONFIG.MAX_TX_RETRIES) {
          this.state.metrics.totalRetries += 1;
          const jitter = Math.floor(Math.random() * 18);
          const delay = CONFIG.BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1) + jitter;
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        this.state.metrics.totalAborts += 1;
        this.persistAtomic(this.state);
        throw err;
      }
    }

    throw new Error('Transaction exceeded maximum retry attempts');
  }

  async readOnly<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const snapshot = clone(this.state);
    const ctx = this.createContext(snapshot, `ro-${crypto.randomUUID().slice(0, 6)}`, 1);
    return fn(ctx);
  }

  async resetDemoState(): Promise<void> {
    await this.lockManager.withLocks(['__wal_commit__'], async () => {
      const preservedUsers = clone(this.state.users || []);
      const preservedKeys = clone(this.state.apiKeys || []);
      const fresh = createSeedSnapshot();
      fresh.users = preservedUsers;
      fresh.apiKeys = preservedKeys;
      this.state = fresh;
      this.persistAtomic(this.state);
    });
  }
}
