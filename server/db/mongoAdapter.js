import crypto from "crypto";
import mongoose from "mongoose";
import { CONFIG } from "../config.js";
import {
  ConflictError,
  isDuplicateKeyError,
  isTransientError,
  NotFoundError,
  PreconditionFailedError,
  TransientTransactionError
} from "../errors.js";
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
  WaitlistEntryModel
} from "../models/mongoModels.js";
import { createSeedSnapshot } from "./seedData.js";
function stripMongoId(doc) {
  const plain = doc && typeof doc === "object" && "toObject" in doc && typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  delete plain._id;
  return plain;
}
class MongoAcidAdapter {
  uri;
  totalCommits = 0;
  totalAborts = 0;
  totalRetries = 0;
  activeTransactions = 0;
  lastCommitAt = null;
  constructor(uri) {
    this.uri = uri;
  }
  async init() {
    await mongoose.connect(this.uri, { serverSelectionTimeoutMS: 5e3 });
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
      KitchenTicketModel.syncIndexes()
    ]);
    const existing = await RestaurantModel.countDocuments();
    if (existing === 0) {
      await this.seedDatabase();
    }
  }
  async seedDatabase() {
    const seed = createSeedSnapshot();
    await RestaurantModel.insertMany(seed.restaurants);
    await TableModel.insertMany(seed.tables);
    await ReservationModel.insertMany(seed.reservations);
    await SlotLockModel.insertMany(seed.slotLocks);
    await WaitlistEntryModel.insertMany(seed.waitlist);
    await AuditLogModel.insertMany(seed.auditLogs);
    await OutboxEventModel.insertMany(seed.outboxEvents);
  }
  getEngineStatus() {
    return {
      mode: "mongodb-replica-set",
      label: "MongoDB Replica Set (Mongoose Multi-Doc ACID)",
      isolationLevel: "Snapshot Isolation (readConcern: snapshot)",
      writeConcern: "w: majority, j: true",
      walPersisted: true,
      totalCommits: this.totalCommits,
      totalAborts: this.totalAborts,
      totalRetries: this.totalRetries,
      activeTransactions: this.activeTransactions,
      lockContentionEvents: this.totalRetries,
      lastCommitAt: this.lastCommitAt
    };
  }
  createContext(session, txId, attempt) {
    const opt = session ? { session } : {};
    return {
      txId,
      attempt,
      isolationLevel: "MongoDB Snapshot (majority)",
      async findRestaurantById(id) {
        const doc = await RestaurantModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async findRestaurantBySlug(slug) {
        const doc = await RestaurantModel.findOne({ slug: slug.trim().toLowerCase() }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async listRestaurants() {
        const docs = await RestaurantModel.find({}, null, opt).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async listRestaurantsByIds(ids) {
        if (ids.length === 0) return [];
        const docs = await RestaurantModel.find({ id: { $in: ids } }, null, opt).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async insertRestaurant(restaurant) {
        try {
          const [created] = await RestaurantModel.create([restaurant], opt);
          return stripMongoId(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError("Restaurant already exists.", "DUPLICATE_KEY");
          }
          throw err;
        }
      },
      async updateRestaurant(id, patch) {
        const updated = await RestaurantModel.findOneAndUpdate(
          { id },
          { $set: { ...patch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Restaurant ${id} not found`);
        return stripMongoId(updated);
      },
      async findTableById(id) {
        const doc = await TableModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async listTablesByRestaurant(restaurantId) {
        const docs = await TableModel.find({ restaurantId }, null, opt).sort({ code: 1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async insertTable(table) {
        const [created] = await TableModel.create([table], opt);
        return stripMongoId(created);
      },
      async incrementTableVersion(id, expectedVersion) {
        const updated = await TableModel.findOneAndUpdate(
          { id, version: expectedVersion },
          { $inc: { version: 1 }, $set: { updatedAt: (/* @__PURE__ */ new Date()).toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) {
          throw new PreconditionFailedError(
            `Table version conflict on ${id} (expected v${expectedVersion}).`
          );
        }
        return stripMongoId(updated);
      },
      async findReservationById(id) {
        const doc = await ReservationModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async findReservationByCode(code) {
        const doc = await ReservationModel.findOne({ confirmationCode: code }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async listReservations(filters) {
        const query = {};
        if (filters?.restaurantId) query.restaurantId = filters.restaurantId;
        if (filters?.date) query.date = filters.date;
        if (filters?.status) query.status = filters.status;
        if (filters?.search?.trim()) {
          const escaped = filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const rx = new RegExp(escaped, "i");
          query.$or = [
            { confirmationCode: rx },
            { guestName: rx },
            { guestEmail: rx },
            { idempotencyKey: rx }
          ];
        }
        const docs = await ReservationModel.find(query, null, opt).sort({ createdAt: -1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async insertReservation(res) {
        try {
          const [created] = await ReservationModel.create([res], opt);
          return stripMongoId(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError("Duplicate reservation key or confirmation code.", "DUPLICATE_KEY");
          }
          throw err;
        }
      },
      async updateReservationWithOCC(id, expectedVersion, patch) {
        const safePatch = { ...patch };
        delete safePatch.id;
        delete safePatch.version;
        const updated = await ReservationModel.findOneAndUpdate(
          { id, version: expectedVersion },
          {
            $set: { ...safePatch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() },
            $inc: { version: 1 }
          },
          { new: true, ...opt }
        ).lean();
        if (!updated) {
          const exists = await ReservationModel.findOne({ id }, { version: 1, status: 1 }, opt).lean();
          if (!exists) throw new NotFoundError(`Reservation ${id} not found`);
          throw new PreconditionFailedError(
            `Reservation was modified concurrently (expected v${expectedVersion}, actual v${exists.version}).`
          );
        }
        return stripMongoId(updated);
      },
      async findSlotLock(tableId, date, slotTime) {
        const doc = await SlotLockModel.findOne({ tableId, date, slotTime }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async listSlotLocks(restaurantId, date) {
        const query = {};
        if (restaurantId) query.restaurantId = restaurantId;
        if (date) query.date = date;
        const docs = await SlotLockModel.find(query, null, opt).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async insertSlotLock(lock) {
        try {
          const [created] = await SlotLockModel.create([lock], opt);
          return stripMongoId(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError(
              `Table slot ${lock.date} ${lock.slotTime} is already locked by another transaction.`,
              "SLOT_ALREADY_LOCKED",
              { tableId: lock.tableId, date: lock.date, slotTime: lock.slotTime }
            );
          }
          throw err;
        }
      },
      async updateSlotLock(id, patch) {
        const updated = await SlotLockModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`SlotLock ${id} not found`);
        return stripMongoId(updated);
      },
      async deleteSlotLockByReservation(reservationId) {
        const res = await SlotLockModel.deleteMany({ reservationId }, opt);
        return res.deletedCount || 0;
      },
      async findIdempotencyRecord(key) {
        const doc = await IdempotencyRecordModel.findOne({ key }, null, opt).lean();
        if (!doc) return null;
        const rec = stripMongoId(doc);
        if (new Date(rec.expiresAt).getTime() <= Date.now()) {
          await IdempotencyRecordModel.deleteOne({ key }, opt);
          return null;
        }
        return rec;
      },
      async insertIdempotencyRecord(record) {
        try {
          const [created] = await IdempotencyRecordModel.create([record], opt);
          return stripMongoId(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError("Idempotency key already recorded.", "DUPLICATE_KEY");
          }
          throw err;
        }
      },
      async deleteExpiredIdempotency(nowIso) {
        const res = await IdempotencyRecordModel.deleteMany({ expiresAt: { $lte: nowIso } }, opt);
        return res.deletedCount || 0;
      },
      async insertOutboxEvent(event) {
        const [created] = await OutboxEventModel.create([event], opt);
        return stripMongoId(created);
      },
      async listOutboxEvents(status) {
        const query = status ? { status } : {};
        const docs = await OutboxEventModel.find(query, null, opt).sort({ createdAt: -1 }).limit(150).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async updateOutboxEvent(id, patch) {
        const updated = await OutboxEventModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Outbox event ${id} not found`);
        return stripMongoId(updated);
      },
      async insertAuditLog(log) {
        const [created] = await AuditLogModel.create([log], opt);
        return stripMongoId(created);
      },
      async listAuditLogs(limit = 100) {
        const docs = await AuditLogModel.find({}, null, opt).sort({ createdAt: -1 }).limit(Math.min(limit, 300)).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async findWaitlistById(id) {
        const doc = await WaitlistEntryModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async listWaitlist(restaurantId) {
        const query = restaurantId ? { restaurantId } : {};
        const docs = await WaitlistEntryModel.find(query, null, opt).sort({ priorityScore: -1, createdAt: 1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async insertWaitlist(entry) {
        const [created] = await WaitlistEntryModel.create([entry], opt);
        return stripMongoId(created);
      },
      async updateWaitlist(id, patch) {
        const updated = await WaitlistEntryModel.findOneAndUpdate(
          { id },
          { $set: { ...patch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Waitlist entry ${id} not found`);
        return stripMongoId(updated);
      },
      async findUserByEmail(email) {
        const doc = await UserModel.findOne({ email: email.trim().toLowerCase() }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async findUserById(id) {
        const doc = await UserModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async countUsers(restaurantId) {
        const query = restaurantId ? { restaurantIds: restaurantId } : {};
        return UserModel.countDocuments(query, opt);
      },
      async insertUser(user) {
        try {
          const [created] = await UserModel.create(
            [{ ...user, email: user.email.trim().toLowerCase() }],
            opt
          );
          return stripMongoId(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError("An account with this email already exists.", "DUPLICATE_EMAIL");
          }
          throw err;
        }
      },
      async addRestaurantToUser(userId, restaurantId) {
        const current = await UserModel.findOne({ id: userId }, null, opt).lean();
        if (!current) throw new NotFoundError(`User ${userId} not found`);
        const updated = await UserModel.findOneAndUpdate(
          { id: userId },
          {
            $addToSet: { restaurantIds: restaurantId },
            $set: {
              restaurantId: current.restaurantId || restaurantId,
              updatedAt: (/* @__PURE__ */ new Date()).toISOString()
            }
          },
          { new: true, ...opt }
        ).lean();
        return stripMongoId(updated);
      },
      async listApiKeys(restaurantId) {
        const docs = await ApiKeyModel.find({ restaurantId }, null, opt).sort({ createdAt: -1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async findApiKeyById(id) {
        const doc = await ApiKeyModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async findApiKeyByHash(keyHash) {
        const doc = await ApiKeyModel.findOne({ keyHash }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async insertApiKey(record) {
        try {
          const [created] = await ApiKeyModel.create([record], opt);
          return stripMongoId(created);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            throw new ConflictError("API key collision.", "DUPLICATE_KEY");
          }
          throw err;
        }
      },
      async updateApiKey(id, patch) {
        const updated = await ApiKeyModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`API key ${id} not found`);
        return stripMongoId(updated);
      },
      async listMenuItems(restaurantId) {
        const docs = await MenuItemModel.find({ restaurantId }, null, opt).sort({ sortOrder: 1, name: 1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async findMenuItemById(id) {
        const doc = await MenuItemModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async insertMenuItem(item) {
        const [created] = await MenuItemModel.create([item], opt);
        return stripMongoId(created);
      },
      async updateMenuItem(id, patch) {
        const updated = await MenuItemModel.findOneAndUpdate(
          { id },
          { $set: { ...patch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Menu item ${id} not found`);
        return stripMongoId(updated);
      },
      async deleteMenuItem(id) {
        const res = await MenuItemModel.deleteOne({ id }, opt);
        return res.deletedCount || 0;
      },
      async listOrders(restaurantId, filters) {
        const query = { restaurantId };
        if (filters?.status) query.status = filters.status;
        if (filters?.date) {
          query.createdAt = { $regex: `^${filters.date}` };
        }
        const docs = await TableOrderModel.find(query, null, opt).sort({ updatedAt: -1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async findOrderById(id) {
        const doc = await TableOrderModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async findOpenOrderByTable(tableId) {
        const doc = await TableOrderModel.findOne(
          { tableId, status: { $in: ["OPEN", "BILL_REQUESTED"] } },
          null,
          opt
        ).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async insertOrder(order) {
        const [created] = await TableOrderModel.create([order], opt);
        return stripMongoId(created);
      },
      async updateOrderWithOCC(id, expectedVersion, patch) {
        const safePatch = { ...patch };
        delete safePatch.id;
        delete safePatch.version;
        const updated = await TableOrderModel.findOneAndUpdate(
          { id, version: expectedVersion },
          {
            $set: { ...safePatch, updatedAt: (/* @__PURE__ */ new Date()).toISOString() },
            $inc: { version: 1 }
          },
          { new: true, ...opt }
        ).lean();
        if (!updated) {
          const exists = await TableOrderModel.findOne({ id }, { version: 1 }, opt).lean();
          if (!exists) throw new NotFoundError(`Order ${id} not found`);
          throw new PreconditionFailedError(
            `Order was updated concurrently (expected v${expectedVersion}, actual v${exists.version}).`
          );
        }
        return stripMongoId(updated);
      },
      async listKitchenTickets(restaurantId, statuses) {
        const query = { restaurantId };
        if (statuses && statuses.length > 0) query.status = { $in: statuses };
        const docs = await KitchenTicketModel.find(query, null, opt).sort({ createdAt: 1 }).lean();
        return docs.map((d) => stripMongoId(d));
      },
      async findKitchenTicketById(id) {
        const doc = await KitchenTicketModel.findOne({ id }, null, opt).lean();
        return doc ? stripMongoId(doc) : null;
      },
      async insertKitchenTicket(ticket) {
        const [created] = await KitchenTicketModel.create([ticket], opt);
        return stripMongoId(created);
      },
      async updateKitchenTicket(id, patch) {
        const updated = await KitchenTicketModel.findOneAndUpdate(
          { id },
          { $set: patch },
          { new: true, ...opt }
        ).lean();
        if (!updated) throw new NotFoundError(`Kitchen ticket ${id} not found`);
        return stripMongoId(updated);
      }
    };
  }
  async runInTransaction(_label, fn, options) {
    const startMs = performance.now();
    const txId = `tx-${crypto.randomUUID().slice(0, 8)}`;
    let transientInjected = false;
    for (let attempt = 1; attempt <= CONFIG.MAX_TX_RETRIES; attempt++) {
      const session = await mongoose.startSession();
      this.activeTransactions += 1;
      try {
        session.startTransaction({
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority", j: true }
        });
        if (options?.simulateTransientOnce && !transientInjected) {
          transientInjected = true;
          throw new TransientTransactionError("Simulated MongoDB WriteConflict (112) on attempt 1.");
        }
        const ctx = this.createContext(session, txId, attempt);
        const result = await fn(ctx);
        await session.commitTransaction();
        this.totalCommits += 1;
        this.lastCommitAt = (/* @__PURE__ */ new Date()).toISOString();
        return {
          result,
          txId,
          attempts: attempt,
          durationMs: Number((performance.now() - startMs).toFixed(2))
        };
      } catch (err) {
        if (session.inTransaction()) {
          await session.abortTransaction();
        }
        if (isTransientError(err) && attempt < CONFIG.MAX_TX_RETRIES) {
          this.totalRetries += 1;
          const jitter = Math.floor(Math.random() * 18);
          await new Promise(
            (r) => setTimeout(r, CONFIG.BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1) + jitter)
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
    throw new Error("MongoDB transaction exceeded maximum retries");
  }
  async readOnly(fn) {
    const ctx = this.createContext(null, `ro-${crypto.randomUUID().slice(0, 6)}`, 1);
    return fn(ctx);
  }
  async resetDemoState() {
    await Promise.all([
      RestaurantModel.deleteMany({}),
      TableModel.deleteMany({}),
      ReservationModel.deleteMany({}),
      SlotLockModel.deleteMany({}),
      IdempotencyRecordModel.deleteMany({}),
      OutboxEventModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      WaitlistEntryModel.deleteMany({})
    ]);
    await this.seedDatabase();
  }
}
export {
  MongoAcidAdapter
};
