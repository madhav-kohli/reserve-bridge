import crypto from "crypto";
import { assertRestaurantAccess, resolveOwnerRestaurantId } from "../auth/jwt.js";
import { getDb } from "../db/index.js";
import { buildStarterMenu } from "../db/seedData.js";
import { NotFoundError } from "../errors.js";
import { wsHub } from "../realtime/wsHub.js";
import {
  addItemToOrder,
  advanceKitchenTicketStatus,
  fireKitchenOrderTicket,
  getShiftReport as buildShiftReport,
  openOrGetTableOrder,
  settleTableOrder,
  updateOrderCharges as applyOrderCharges,
  updateOrderItemQuantity
} from "../services/posService.js";
import {
  addOrderItemSchema,
  createMenuItemSchema,
  openOrderSchema,
  parseSafe,
  settleOrderSchema,
  updateKotStatusSchema,
  updateMenuItemSchema,
  updateOrderChargesSchema,
  updateOrderItemQtySchema
} from "../validation.js";
async function listMenu(req, res) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const items = await db.readOnly((tx) => tx.listMenuItems(restaurantId));
  res.json({ items });
}
async function seedMenu(req, res) {
  const db = getDb();
  const requested = typeof req.body?.restaurantId === "string" ? req.body.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const { result: items } = await db.runInTransaction("menu.seed_starter", async (tx) => {
    const existing = await tx.listMenuItems(restaurantId);
    if (existing.length > 0) return existing;
    const starter = buildStarterMenu(restaurantId);
    for (const item of starter) {
      await tx.insertMenuItem(item);
    }
    return starter;
  });
  res.status(201).json({ items });
}
async function createMenuItem(req, res) {
  const body = parseSafe(createMenuItemSchema, req.body);
  const restaurantId = resolveOwnerRestaurantId(req, body.restaurantId);
  const db = getDb();
  const { result: item } = await db.runInTransaction("menu.create", async (tx) => {
    const existing = await tx.listMenuItems(restaurantId);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: `mnu-${crypto.randomUUID().slice(0, 8)}`,
      restaurantId,
      name: body.name,
      category: body.category,
      description: body.description,
      price: Math.round(body.price),
      isVeg: body.isVeg,
      isAvailable: true,
      prepMinutes: body.prepMinutes,
      sortOrder: existing.length,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    return tx.insertMenuItem(record);
  });
  res.status(201).json({ item });
}
async function updateMenuItem(req, res) {
  const itemId = String(req.params.id);
  const body = parseSafe(updateMenuItemSchema, req.body);
  const db = getDb();
  const { result: item } = await db.runInTransaction("menu.update", async (tx) => {
    const existing = await tx.findMenuItemById(itemId);
    if (!existing) throw new NotFoundError("Menu item not found.");
    assertRestaurantAccess(req, existing.restaurantId);
    return tx.updateMenuItem(itemId, body);
  });
  res.json({ item });
}
async function deleteMenuItem(req, res) {
  const itemId = String(req.params.id);
  const db = getDb();
  await db.runInTransaction("menu.delete", async (tx) => {
    const existing = await tx.findMenuItemById(itemId);
    if (!existing) throw new NotFoundError("Menu item not found.");
    assertRestaurantAccess(req, existing.restaurantId);
    await tx.deleteMenuItem(itemId);
  });
  res.json({ ok: true });
}
async function listOrders(req, res) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const status = typeof req.query.status === "string" && req.query.status ? req.query.status : void 0;
  const orders = await db.readOnly((tx) => tx.listOrders(restaurantId, { status }));
  res.json({ orders });
}
async function openOrder(req, res) {
  const body = parseSafe(openOrderSchema, req.body);
  const restaurantId = resolveOwnerRestaurantId(req, body.restaurantId);
  const result = await openOrGetTableOrder({
    restaurantId,
    tableId: body.tableId,
    reservationId: body.reservationId,
    guestName: body.guestName,
    partySize: body.partySize,
    actor: req.user.email
  });
  wsHub.broadcast({
    type: "pos.order_updated",
    payload: { restaurantId, orderId: result.order.id, tableId: result.order.tableId },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.status(result.created ? 201 : 200).json(result);
}
async function addOrderItem(req, res) {
  const body = parseSafe(addOrderItemSchema, req.body);
  const result = await addItemToOrder({
    orderId: String(req.params.id),
    ownerRestaurantIds: req.user.restaurantIds,
    menuItemId: body.menuItemId,
    quantity: body.quantity,
    note: body.note
  });
  wsHub.broadcast({
    type: "pos.order_updated",
    payload: { restaurantId: result.order.restaurantId, orderId: result.order.id },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json(result);
}
async function updateOrderItemQty(req, res) {
  const body = parseSafe(updateOrderItemQtySchema, req.body);
  const result = await updateOrderItemQuantity({
    orderId: String(req.params.id),
    itemId: String(req.params.itemId),
    quantity: body.quantity,
    note: body.note,
    ownerRestaurantIds: req.user.restaurantIds
  });
  wsHub.broadcast({
    type: "pos.order_updated",
    payload: { restaurantId: result.order.restaurantId, orderId: result.order.id },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json(result);
}
async function sendOrderKot(req, res) {
  const result = await fireKitchenOrderTicket({
    orderId: String(req.params.id),
    ownerRestaurantIds: req.user.restaurantIds,
    actor: req.user.email
  });
  wsHub.broadcast({
    type: "kot.updated",
    payload: {
      restaurantId: result.order.restaurantId,
      tableCode: result.order.tableCode,
      ticketNumber: result.ticket.ticketNumber
    },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.status(201).json(result);
}
async function updateOrderCharges(req, res) {
  const body = parseSafe(updateOrderChargesSchema, req.body);
  const result = await applyOrderCharges({
    orderId: String(req.params.id),
    expectedVersion: body.expectedVersion,
    discountPercent: body.discountPercent,
    serviceChargePercent: body.serviceChargePercent,
    markBillRequested: body.markBillRequested,
    ownerRestaurantIds: req.user.restaurantIds
  });
  wsHub.broadcast({
    type: "pos.order_updated",
    payload: { restaurantId: result.order.restaurantId, orderId: result.order.id },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json(result);
}
async function settleOrder(req, res) {
  const body = parseSafe(settleOrderSchema, req.body);
  const result = await settleTableOrder({
    orderId: String(req.params.id),
    expectedVersion: body.expectedVersion,
    paymentMethod: body.paymentMethod,
    ownerRestaurantIds: req.user.restaurantIds,
    actor: req.user.email
  });
  wsHub.broadcast({
    type: "order.paid",
    payload: {
      restaurantId: result.order.restaurantId,
      orderId: result.order.id,
      tableCode: result.order.tableCode,
      grandTotal: result.order.grandTotal,
      paymentMethod: body.paymentMethod
    },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json(result);
}
async function listKot(req, res) {
  const db = getDb();
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const includeServed = req.query.includeServed === "true";
  const statuses = includeServed ? void 0 : ["NEW", "PREPARING", "READY"];
  const tickets = await db.readOnly((tx) => tx.listKitchenTickets(restaurantId, statuses));
  res.json({ tickets });
}
async function updateKotStatus(req, res) {
  const body = parseSafe(updateKotStatusSchema, req.body);
  const result = await advanceKitchenTicketStatus({
    ticketId: String(req.params.id),
    status: body.status,
    ownerRestaurantIds: req.user.restaurantIds
  });
  wsHub.broadcast({
    type: "kot.updated",
    payload: {
      restaurantId: result.ticket.restaurantId,
      tableCode: result.ticket.tableCode,
      status: result.ticket.status
    },
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json(result);
}
async function getShiftReport(req, res) {
  const requested = typeof req.query.restaurantId === "string" ? req.query.restaurantId : void 0;
  const restaurantId = resolveOwnerRestaurantId(req, requested);
  const date = typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const report = await buildShiftReport(restaurantId, date);
  res.json(report);
}
export {
  addOrderItem,
  createMenuItem,
  deleteMenuItem,
  getShiftReport,
  listKot,
  listMenu,
  listOrders,
  openOrder,
  seedMenu,
  sendOrderKot,
  settleOrder,
  updateKotStatus,
  updateMenuItem,
  updateOrderCharges,
  updateOrderItemQty
};
