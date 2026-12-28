import crypto from 'crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { CONFIG } from '../config.ts';
import {
  ConflictError,
  isDuplicateKeyError,
  isTransientError,
  NotFoundError,
  PreconditionFailedError,
  TransientTransactionError,
} from '../errors.ts';
import {
  ApiKeyModel,
  AuditLogModel,
  IdempotencyRecordModel,
  KitchenTicketModel,
  MenuItemModel,
  OutboxEventModel,
  ReservationModel,
  RestaurantModel,
  SlotLockModel,
  TableModel,
  TableOrderModel,
  UserModel,
  WaitlistEntryModel,
} from '../models/mongoModels.ts';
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
  TableEntity,
  TableOrder,
  TransactionContext,
  User,
  WaitlistEntry,
} from './types.ts';

function stripMongoId<T>(doc: unknown): T {
  const plain =
    doc && typeof doc === 'object' && 'toObject' in doc && typeof (doc as { toObject: () => unknown }).toObject === 'function'
      ? (doc as { toObject: () => Record<string, unknown> }).toObject()
      : { ...(doc as Record<string, unknown>) };
  delete plain._id;
  return plain as T;
}

/**
 * Production MongoDB Replica Set adapter implementing true multi-document
 * ACID transactions with snapshot readConcern, majority writeConcern,
 * Optimistic Concurrency Control, and exponential backoff retries.
 */
export class MongoAcidAdapter implements DataStoreAdapter {
  private readonly uri: string;
  private totalCommits = 0;
  private totalAborts = 0;
  private totalRetries = 0;
  private activeTransactions = 0;
  private lastCommitAt: string | null = null;

  constructor(uri: string) {
    this.uri = uri;
  }

  async init(): Promise<void> {
    await mongoose.connect(this.uri, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      RestaurantModel.syncIndexes(),
      TableModel.syncIndexes(),
      ReservationModel.syncIndexes(),
      SlotLockModel.syncIndexes(),
      IdempotencyRecordModel.syncIndexes(),
      OutboxEventModel.syncIndexes(),
      AuditLogModel.syncIndexes(),
      WaitlistEntryModel.syncIndexes(),
      UserModel.syncIndexes(),
      ApiKeyModel.syncIndexes(),
      MenuItemModel.syncIndexes(),
      TableOrderModel.syncIndexes(),
      KitchenTicketModel.syncIndexes(),
    ]);

    const existing = await RestaurantModel.countDocuments();
    if (existing === 0) {
      await this.seedDatabase();
    }
  }

  private async seedDatabase(): Promise<void> {
    const seed = createSeedSnapshot();
    await RestaurantModel.insertMany(seed.restaurants);
    await TableModel.insertMany(seed.tables);
    await ReservationModel.insertMany(seed.reservations);
    await SlotLockModel.insertMany(seed.slotLocks);
    await WaitlistEntryModel.insertMany(seed.waitlist);
    await AuditLogModel.insertMany(seed.auditLogs);
    await OutboxEventModel.insertMany(seed.outboxEvents);
  }

  getEngineStatus(): EngineStatus {
    return {
      mode: 'mongodb-replica-set',
      label: 'MongoDB Replica Set (Mongoose Multi-Doc ACID)',
      isolationLevel: 'Snapshot Isolation (readConcern: snapshot)',
      writeConcern: 'w: majority, j: true',
      walPersisted: true,
      totalCommits: this.totalCommits,
      totalAborts: this.totalAborts,
      totalRetries: this.totalRetries,
      activeTransactions: this.activeTransactions,
      lockContentionEvents: this.totalRetries,
      lastCommitAt: this.lastCommitAt,
    };
  }

  private createContext(session: ClientSession | null, txId: string, attempt: number): TransactionContext {
    const opt = session ? { session } : {};

    return {
      txId,
      attempt,
      isolationLevel: 'MongoDB Snapshot (majority)',

      async findRestaurantById(id: string): Promise<Restaurant | null> {
        const doc = await RestaurantModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<Restaurant>(doc) : null;
      },

      async findRestaurantBySlug(slug: string): Promise<Restaurant | null> {
        const doc = await RestaurantModel.findOne({ slug: slug.trim().toLowerCase() }, null, opt).lean();
        return doc ? stripMongoId<Restaurant>(doc) : null;
      },

      async listRestaurants(): Promise<Restaurant[]> {
        const docs = await RestaurantModel.find({}, null, opt).lean();
        return docs.map((d) => stripMongoId<Restaurant>(d));
      },

      async listRestaurantsByIds(ids: string[]): Promise<Restaurant[]> {
        if (ids.length === 0) return [];
        const docs = await RestaurantModel.find({ id: { $in: ids } }, null, opt).lean();
        return docs.map((d) => stripMongoId<Restaurant>(d));
      },

      async insertRestaurant(restaurant: Restaurant): Promise<Restaurant> {
        try {
          const [created] = await RestaurantModel.create([restaurant], opt);
          return stripMongoId<Restaurant>(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError('Restaurant already exists.', 'DUPLICATE_KEY');
          }
          throw err;
        }
      },

      async updateRestaurant(id: string, patch: Partial<Restaurant>): Promise<Restaurant> {
        const updated = await RestaurantModel.findOneAndUpdate(
          { id },
          { $set: { ...patch, updatedAt: new Date().toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Restaurant ${id} not found`);
        return stripMongoId<Restaurant>(updated);
      },

      async findTableById(id: string): Promise<TableEntity | null> {
        const doc = await TableModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<TableEntity>(doc) : null;
      },

      async listTablesByRestaurant(restaurantId: string): Promise<TableEntity[]> {
        const docs = await TableModel.find({ restaurantId }, null, opt).sort({ code: 1 }).lean();
        return docs.map((d) => stripMongoId<TableEntity>(d));
      },

      async insertTable(table: TableEntity): Promise<TableEntity> {
        const [created] = await TableModel.create([table], opt);
        return stripMongoId<TableEntity>(created);
      },

      async incrementTableVersion(id: string, expectedVersion: number): Promise<TableEntity> {
        const updated = await TableModel.findOneAndUpdate(
          { id, version: expectedVersion },
          { $inc: { version: 1 }, $set: { updatedAt: new Date().toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) {
          throw new PreconditionFailedError(
            `Table version conflict on ${id} (expected v${expectedVersion}).`
          );
        }
        return stripMongoId<TableEntity>(updated);
      },

      async findReservationById(id: string): Promise<Reservation | null> {
        const doc = await ReservationModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<Reservation>(doc) : null;
      },

      async findReservationByCode(code: string): Promise<Reservation | null> {
        const doc = await ReservationModel.findOne({ confirmationCode: code }, null, opt).lean();
        return doc ? stripMongoId<Reservation>(doc) : null;
      },

      async listReservations(filters?: {
        restaurantId?: string;
        date?: string;
        status?: ReservationStatus;
        search?: string;
      }): Promise<Reservation[]> {
        const query: Record<string, unknown> = {};
        if (filters?.restaurantId) query.restaurantId = filters.restaurantId;
        if (filters?.date) query.date = filters.date;
        if (filters?.status) query.status = filters.status;
        if (filters?.search?.trim()) {
          const escaped = filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const rx = new RegExp(escaped, 'i');
          query.$or = [
            { confirmationCode: rx },
            { guestName: rx },
            { guestEmail: rx },
            { idempotencyKey: rx },
          ];
        }
        const docs = await ReservationModel.find(query, null, opt).sort({ createdAt: -1 }).lean();
        return docs.map((d) => stripMongoId<Reservation>(d));
      },

      async insertReservation(res: Reservation): Promise<Reservation> {
        try {
          const [created] = await ReservationModel.create([res], opt);
          return stripMongoId<Reservation>(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError('Duplicate reservation key or confirmation code.', 'DUPLICATE_KEY');
          }
          throw err;
        }
      },

      async updateReservationWithOCC(
        id: string,
        expectedVersion: number,
        patch: Partial<Reservation>
      ): Promise<Reservation> {
        const safePatch = { ...patch };
        delete safePatch.id;
        delete safePatch.version;
        const updated = await ReservationModel.findOneAndUpdate(
          { id, version: expectedVersion },
          {
            $set: { ...safePatch, updatedAt: new Date().toISOString() },
            $inc: { version: 1 },
          },
          { new: true, ...opt }
        ).lean();
        if (!updated) {
          const exists = await ReservationModel.findOne({ id }, { version: 1, status: 1 }, opt).lean();
          if (!exists) throw new NotFoundError(`Reservation ${id} not found`);
          throw new PreconditionFailedError(
            `Reservation was modified concurrently (expected v${expectedVersion}, actual v${(exists as { version: number }).version}).`
          );
        }
        return stripMongoId<Reservation>(updated);
      },

      async findSlotLock(tableId: string, date: string, slotTime: string): Promise<SlotLock | null> {
        const doc = await SlotLockModel.findOne({ tableId, date, slotTime }, null, opt).lean();
        return doc ? stripMongoId<SlotLock>(doc) : null;
      },

      async listSlotLocks(restaurantId?: string, date?: string): Promise<SlotLock[]> {
        const query: Record<string, unknown> = {};
        if (restaurantId) query.restaurantId = restaurantId;
        if (date) query.date = date;
        const docs = await SlotLockModel.find(query, null, opt).lean();
        return docs.map((d) => stripMongoId<SlotLock>(d));
      },

      async insertSlotLock(lock: SlotLock): Promise<SlotLock> {
        try {
          const [created] = await SlotLockModel.create([lock], opt);
          return stripMongoId<SlotLock>(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError(
              `Table slot ${lock.date} ${lock.slotTime} is already locked by another transaction.`,
              'SLOT_ALREADY_LOCKED',
              { tableId: lock.tableId, date: lock.date, slotTime: lock.slotTime }
            );
          }
          throw err;
        }
      },

      async updateSlotLock(id: string, patch: Partial<SlotLock>): Promise<SlotLock> {
        const updated = await SlotLockModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`SlotLock ${id} not found`);
        return stripMongoId<SlotLock>(updated);
      },

      async deleteSlotLockByReservation(reservationId: string): Promise<number> {
        const res = await SlotLockModel.deleteMany({ reservationId }, opt);
        return res.deletedCount || 0;
      },

      async findIdempotencyRecord(key: string): Promise<IdempotencyRecord | null> {
        const doc = await IdempotencyRecordModel.findOne({ key }, null, opt).lean();
        if (!doc) return null;
        const rec = stripMongoId<IdempotencyRecord>(doc);
        if (new Date(rec.expiresAt).getTime() <= Date.now()) {
          await IdempotencyRecordModel.deleteOne({ key }, opt);
          return null;
        }
        return rec;
      },

      async insertIdempotencyRecord(record: IdempotencyRecord): Promise<IdempotencyRecord> {
        try {
          const [created] = await IdempotencyRecordModel.create([record], opt);
          return stripMongoId<IdempotencyRecord>(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError('Idempotency key already recorded.', 'DUPLICATE_KEY');
          }
          throw err;
        }
      },

      async deleteExpiredIdempotency(nowIso: string): Promise<number> {
        const res = await IdempotencyRecordModel.deleteMany({ expiresAt: { $lte: nowIso } }, opt);
        return res.deletedCount || 0;
      },

      async insertOutboxEvent(event: OutboxEvent): Promise<OutboxEvent> {
        const [created] = await OutboxEventModel.create([event], opt);
        return stripMongoId<OutboxEvent>(created);
      },

      async listOutboxEvents(status?: OutboxStatus): Promise<OutboxEvent[]> {
        const query = status ? { status } : {};
        const docs = await OutboxEventModel.find(query, null, opt)
          .sort({ createdAt: -1 })
          .limit(150)
          .lean();
        return docs.map((d) => stripMongoId<OutboxEvent>(d));
      },

      async updateOutboxEvent(id: string, patch: Partial<OutboxEvent>): Promise<OutboxEvent> {
        const updated = await OutboxEventModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Outbox event ${id} not found`);
        return stripMongoId<OutboxEvent>(updated);
      },

      async insertAuditLog(log: AuditLog): Promise<AuditLog> {
        const [created] = await AuditLogModel.create([log], opt);
        return stripMongoId<AuditLog>(created);
      },

      async listAuditLogs(limit = 100): Promise<AuditLog[]> {
        const docs = await AuditLogModel.find({}, null, opt)
          .sort({ createdAt: -1 })
          .limit(Math.min(limit, 300))
          .lean();
        return docs.map((d) => stripMongoId<AuditLog>(d));
      },

      async findWaitlistById(id: string): Promise<WaitlistEntry | null> {
        const doc = await WaitlistEntryModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<WaitlistEntry>(doc) : null;
      },

      async listWaitlist(restaurantId?: string): Promise<WaitlistEntry[]> {
        const query = restaurantId ? { restaurantId } : {};
        const docs = await WaitlistEntryModel.find(query, null, opt)
          .sort({ priorityScore: -1, createdAt: 1 })
          .lean();
        return docs.map((d) => stripMongoId<WaitlistEntry>(d));
      },

      async insertWaitlist(entry: WaitlistEntry): Promise<WaitlistEntry> {
        const [created] = await WaitlistEntryModel.create([entry], opt);
        return stripMongoId<WaitlistEntry>(created);
      },

      async updateWaitlist(id: string, patch: Partial<WaitlistEntry>): Promise<WaitlistEntry> {
        const updated = await WaitlistEntryModel.findOneAndUpdate(
          { id },
          { $set: { ...patch, updatedAt: new Date().toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Waitlist entry ${id} not found`);
        return stripMongoId<WaitlistEntry>(updated);
      },

      async findUserByEmail(email: string): Promise<User | null> {
        const doc = await UserModel.findOne({ email: email.trim().toLowerCase() }, null, opt).lean();
        return doc ? stripMongoId<User>(doc) : null;
      },

      async findUserById(id: string): Promise<User | null> {
        const doc = await UserModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<User>(doc) : null;
      },

      async countUsers(restaurantId?: string): Promise<number> {
        const query = restaurantId ? { restaurantIds: restaurantId } : {};
        return UserModel.countDocuments(query, opt);
      },

      async insertUser(user: User): Promise<User> {
        try {
          const [created] = await UserModel.create(
            [{ ...user, email: user.email.trim().toLowerCase() }],
            opt
          );
          return stripMongoId<User>(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError('An account with this email already exists.', 'DUPLICATE_EMAIL');
          }
          throw err;
        }
      },

      async addRestaurantToUser(userId: string, restaurantId: string): Promise<User> {
        const current = await UserModel.findOne({ id: userId }, null, opt).lean();
        if (!current) throw new NotFoundError(`User ${userId} not found`);
        const updated = await UserModel.findOneAndUpdate(
          { id: userId },
          {
            $addToSet: { restaurantIds: restaurantId },
            $set: {
              restaurantId: (current as { restaurantId?: string }).restaurantId || restaurantId,
              updatedAt: new Date().toISOString(),
            },
          },
          { new: true, ...opt }
        ).lean();
        return stripMongoId<User>(updated);
      },

      async listApiKeys(restaurantId: string): Promise<ApiKeyRecord[]> {
        const docs = await ApiKeyModel.find({ restaurantId }, null, opt)
          .sort({ createdAt: -1 })
          .lean();
        return docs.map((d) => stripMongoId<ApiKeyRecord>(d));
      },

      async findApiKeyById(id: string): Promise<ApiKeyRecord | null> {
        const doc = await ApiKeyModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<ApiKeyRecord>(doc) : null;
      },

      async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
        const doc = await ApiKeyModel.findOne({ keyHash }, null, opt).lean();
        return doc ? stripMongoId<ApiKeyRecord>(doc) : null;
      },

      async insertApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord> {
        try {
          const [created] = await ApiKeyModel.create([record], opt);
          return stripMongoId<ApiKeyRecord>(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError('API key collision.', 'DUPLICATE_KEY');
          }
          throw err;
        }
      },

      async updateApiKey(id: string, patch: Partial<ApiKeyRecord>): Promise<ApiKeyRecord> {
        const updated = await ApiKeyModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`API key ${id} not found`);
        return stripMongoId<ApiKeyRecord>(updated);
      },

      async listMenuItems(restaurantId: string): Promise<MenuItem[]> {
        const docs = await MenuItemModel.find({ restaurantId }, null, opt)
          .sort({ sortOrder: 1, name: 1 })
          .lean();
        return docs.map((d) => stripMongoId<MenuItem>(d));
      },

      async findMenuItemById(id: string): Promise<MenuItem | null> {
        const doc = await MenuItemModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<MenuItem>(doc) : null;
      },

      async insertMenuItem(item: MenuItem): Promise<MenuItem> {
        const [created] = await MenuItemModel.create([item], opt);
        return stripMongoId<MenuItem>(created);
      },

      async updateMenuItem(id: string, patch: Partial<MenuItem>): Promise<MenuItem> {
        const updated = await MenuItemModel.findOneAndUpdate(
          { id },
          { $set: { ...patch, updatedAt: new Date().toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Menu item ${id} not found`);
        return stripMongoId<MenuItem>(updated);
      },

      async deleteMenuItem(id: string): Promise<number> {
        const res = await MenuItemModel.deleteOne({ id }, opt);
        return res.deletedCount || 0;
      },

      async listOrders(
        restaurantId: string,
        filters?: { status?: OrderStatus; date?: string }
      ): Promise<TableOrder[]> {
        const query: Record<string, unknown> = { restaurantId };
        if (filters?.status) query.status = filters.status;
        if (filters?.date) {
          query.createdAt = { $regex: `^${filters.date}` };
        }
        const docs = await TableOrderModel.find(query, null, opt).sort({ updatedAt: -1 }).lean();
        return docs.map((d) => stripMongoId<TableOrder>(d));
      },

      async findOrderById(id: string): Promise<TableOrder | null> {
        const doc = await TableOrderModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<TableOrder>(doc) : null;
      },

      async findOpenOrderByTable(tableId: string): Promise<TableOrder | null> {
        const doc = await TableOrderModel.findOne(
          { tableId, status: { $in: ['OPEN', 'BILL_REQUESTED'] } },
          null,
          opt
        ).lean();
        return doc ? stripMongoId<TableOrder>(doc) : null;
      },

      async insertOrder(order: TableOrder): Promise<TableOrder> {
        const [created] = await TableOrderModel.create([order], opt);
        return stripMongoId<TableOrder>(created);
      },

      async updateOrderWithOCC(
        id: string,
        expectedVersion: number,
        patch: Partial<TableOrder>
      ): Promise<TableOrder> {
        const safePatch = { ...patch };
        delete safePatch.id;
        delete safePatch.version;
        const updated = await TableOrderModel.findOneAndUpdate(
          { id, version: expectedVersion },
          {
            $set: { ...safePatch, updatedAt: new Date().toISOString() },
            $inc: { version: 1 },
          },
          { new: true, ...opt }
        ).lean();
        if (!updated) {
          const exists = await TableOrderModel.findOne({ id }, { version: 1 }, opt).lean();
          if (!exists) throw new NotFoundError(`Order ${id} not found`);
          throw new PreconditionFailedError(
            `Order was updated concurrently (expected v${expectedVersion}, actual v${(exists as { version: number }).version}).`
          );
        }
        return stripMongoId<TableOrder>(updated);
      },

      async listKitchenTickets(restaurantId: string, statuses?: KotStatus[]): Promise<KitchenTicket[]> {
        const query: Record<string, unknown> = { restaurantId };
        if (statuses && statuses.length > 0) query.status = { $in: statuses };
        const docs = await KitchenTicketModel.find(query, null, opt).sort({ createdAt: 1 }).lean();
        return docs.map((d) => stripMongoId<KitchenTicket>(d));
      },

      async findKitchenTicketById(id: string): Promise<KitchenTicket | null> {
        const doc = await KitchenTicketModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId<KitchenTicket>(doc) : null;
      },

      async insertKitchenTicket(ticket: KitchenTicket): Promise<KitchenTicket> {
        const [created] = await KitchenTicketModel.create([ticket], opt);
        return stripMongoId<KitchenTicket>(created);
      },

      async updateKitchenTicket(id: string, patch: Partial<KitchenTicket>): Promise<KitchenTicket> {
        const updated = await KitchenTicketModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Kitchen ticket ${id} not found`);
        return stripMongoId<KitchenTicket>(updated);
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
    let transientInjected = false;

    for (let attempt = 1; attempt <= CONFIG.MAX_TX_RETRIES; attempt++) {
      const session = await mongoose.startSession();
      this.activeTransactions += 1;
      try {
        session.startTransaction({
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority', j: true },
        });

        if (options?.simulateTransientOnce && !transientInjected) {
          transientInjected = true;
          throw new TransientTransactionError('Simulated MongoDB WriteConflict (112) on attempt 1.');
        }

        const ctx = this.createContext(session, txId, attempt);
        const result = await fn(ctx);

        await session.commitTransaction();
        this.totalCommits += 1;
        this.lastCommitAt = new Date().toISOString();
        return {
          result,
          txId,
          attempts: attempt,
          durationMs: Number((performance.now() - startMs).toFixed(2)),
        };
      } catch (err) {
        if (session.inTransaction()) {
          await session.abortTransaction();
        }
        if (isTransientError(err) && attempt < CONFIG.MAX_TX_RETRIES) {
          this.totalRetries += 1;
          const jitter = Math.floor(Math.random() * 18);
          await new Promise((r) =>
            setTimeout(r, CONFIG.BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1) + jitter)
          );
          continue;
        }
        this.totalAborts += 1;
        throw err;
      } finally {
        this.activeTransactions -= 1;
        await session.endSession();
      }
    }

    throw new Error('MongoDB transaction exceeded maximum retries');
  }

  async readOnly<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const ctx = this.createContext(null, `ro-${crypto.randomUUID().slice(0, 6)}`, 1);
    return fn(ctx);
  }

  async resetDemoState(): Promise<void> {
    await Promise.all([
      RestaurantModel.deleteMany({}),
      TableModel.deleteMany({}),
      ReservationModel.deleteMany({}),
      SlotLockModel.deleteMany({}),
      IdempotencyRecordModel.deleteMany({}),
      OutboxEventModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      WaitlistEntryModel.deleteMany({}),
    ]);
    await this.seedDatabase();
  }
}
