import crypto from 'crypto';
import { getDb } from '../db/index.ts';
import type {
  KitchenTicket,
  KotStatus,
  OrderItem,
  PaymentMethod,
  TableOrder,
} from '../db/types.ts';
import { AppError, ConflictError, NotFoundError } from '../errors.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function recalculateOrderTotals(order: {
  items: OrderItem[];
  discountPercent: number;
  serviceChargePercent: number;
}) {
  const subtotal = round2(order.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0));
  const discountAmount = round2(subtotal * (order.discountPercent / 100));
  const taxable = Math.max(0, round2(subtotal - discountAmount));
  const serviceChargeAmount = round2(taxable * (order.serviceChargePercent / 100));
  const cgstAmount = round2(taxable * 0.025);
  const sgstAmount = round2(taxable * 0.025);
  const grandTotal = Math.round(taxable + serviceChargeAmount + cgstAmount + sgstAmount);
  return {
    subtotal,
    discountAmount,
    serviceChargeAmount,
    cgstAmount,
    sgstAmount,
    grandTotal,
  };
}

export async function openOrGetTableOrder(input: {
  restaurantId: string;
  tableId: string;
  reservationId?: string | null;
  guestName?: string;
  partySize?: number;
  actor: string;
}): Promise<{ order: TableOrder; created: boolean; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction(
    'pos.open_order',
    async (tx) => {
      const table = await tx.findTableById(input.tableId);
      if (!table || table.restaurantId !== input.restaurantId) {
        throw new NotFoundError('Table not found for this restaurant.');
      }

      const existing = await tx.findOpenOrderByTable(table.id);
      if (existing) {
        return { order: existing, created: false };
      }

      let guestName = input.guestName || 'Walk-in Guest';
      let partySize = input.partySize || 2;
      let reservationId = input.reservationId || null;

      if (reservationId) {
        const res = await tx.findReservationById(reservationId);
        if (res && res.restaurantId === input.restaurantId) {
          guestName = res.guestName;
          partySize = res.partySize;
          if (res.status === 'CONFIRMED') {
            await tx.updateReservationWithOCC(res.id, res.version, {
              status: 'SEATED',
              seatedAt: new Date().toISOString(),
              txId: tx.txId,
            });
          }
        } else {
          reservationId = null;
        }
      }

      const nowIso = new Date().toISOString();
      const order: TableOrder = {
        id: `ord-${crypto.randomUUID().slice(0, 8)}`,
        orderNumber: `ORD-${crypto.randomInt(1000, 9999)}`,
        restaurantId: input.restaurantId,
        tableId: table.id,
        tableCode: table.code,
        reservationId,
        guestName,
        partySize,
        status: 'OPEN',
        items: [],
        subtotal: 0,
        discountPercent: 0,
        discountAmount: 0,
        serviceChargePercent: 0,
        serviceChargeAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        grandTotal: 0,
        paymentMethod: null,
        paidAt: null,
        currentKotBatch: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await tx.insertOrder(order);

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: 'POS_ORDER_OPENED',
        entityType: 'Table',
        entityId: table.id,
        actor: input.actor,
        isolationLevel: tx.isolationLevel,
        beforeState: null,
        afterState: { orderNumber: order.orderNumber, tableCode: table.code, guestName },
        metadata: { orderId: order.id, reservationId },
        createdAt: nowIso,
      });

      return { order, created: true };
    },
    { lockKeys: [`pos:table:${input.tableId}`] }
  );

  return { ...txOutcome.result, txId: txOutcome.txId };
}

export async function addItemToOrder(input: {
  orderId: string;
  ownerRestaurantIds: string[];
  menuItemId: string;
  quantity: number;
  note?: string;
}): Promise<{ order: TableOrder; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction(
    'pos.add_item',
    async (tx) => {
      const order = await tx.findOrderById(input.orderId);
      if (!order) throw new NotFoundError('Order not found.');
      if (!input.ownerRestaurantIds.includes(order.restaurantId)) {
        throw new AppError(403, 'RESTAURANT_ACCESS_DENIED', 'Cannot modify orders for another restaurant.');
      }
      if (order.status === 'PAID' || order.status === 'VOID') {
        throw new ConflictError(`Order ${order.orderNumber} is already closed.`);
      }

      const menuItem = await tx.findMenuItemById(input.menuItemId);
      if (!menuItem || menuItem.restaurantId !== order.restaurantId) {
        throw new NotFoundError('Menu item not found.');
      }
      if (!menuItem.isAvailable) {
        throw new ConflictError(`${menuItem.name} is currently marked sold out (86).`, 'ITEM_UNAVAILABLE');
      }

      const note = (input.note || '').trim();
      const nextItems = [...order.items];
      // Merge only into unsent items with identical menuItemId & note so sent KOT lines stay immutable
      const existingIdx = nextItems.findIndex(
        (it) => !it.kotSent && it.menuItemId === menuItem.id && it.note === note
      );
      if (existingIdx >= 0) {
        nextItems[existingIdx] = {
          ...nextItems[existingIdx],
          quantity: Math.min(50, nextItems[existingIdx].quantity + input.quantity),
        };
      } else {
        nextItems.push({
          id: `itm-${crypto.randomUUID().slice(0, 8)}`,
          menuItemId: menuItem.id,
          name: menuItem.name,
          unitPrice: menuItem.price,
          quantity: input.quantity,
          isVeg: menuItem.isVeg,
          note,
          kotSent: false,
          kotBatch: 0,
          createdAt: new Date().toISOString(),
        });
      }

      const totals = recalculateOrderTotals({
        items: nextItems,
        discountPercent: order.discountPercent,
        serviceChargePercent: order.serviceChargePercent,
      });

      const updated = await tx.updateOrderWithOCC(order.id, order.version, {
        items: nextItems,
        ...totals,
      });
      return updated;
    },
    { lockKeys: [`pos:order:${input.orderId}`] }
  );

  return { order: txOutcome.result, txId: txOutcome.txId };
}

export async function updateOrderItemQuantity(input: {
  orderId: string;
  itemId: string;
  quantity: number;
  note?: string;
  ownerRestaurantIds: string[];
}): Promise<{ order: TableOrder; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction(
    'pos.update_item_qty',
    async (tx) => {
      const order = await tx.findOrderById(input.orderId);
      if (!order) throw new NotFoundError('Order not found.');
      if (!input.ownerRestaurantIds.includes(order.restaurantId)) {
        throw new AppError(403, 'RESTAURANT_ACCESS_DENIED', 'Cannot modify orders for another restaurant.');
      }
      if (order.status === 'PAID' || order.status === 'VOID') {
        throw new ConflictError(`Order ${order.orderNumber} is already closed.`);
      }

      const idx = order.items.findIndex((i) => i.id === input.itemId);
      if (idx === -1) throw new NotFoundError('Order line item not found.');

      let nextItems = [...order.items];
      if (input.quantity <= 0) {
        nextItems = nextItems.filter((i) => i.id !== input.itemId);
      } else {
        nextItems[idx] = {
          ...nextItems[idx],
          quantity: input.quantity,
          note: input.note !== undefined ? input.note.trim() : nextItems[idx].note,
        };
      }

      const totals = recalculateOrderTotals({
        items: nextItems,
        discountPercent: order.discountPercent,
        serviceChargePercent: order.serviceChargePercent,
      });

      return tx.updateOrderWithOCC(order.id, order.version, {
        items: nextItems,
        ...totals,
      });
    },
    { lockKeys: [`pos:order:${input.orderId}`] }
  );

  return { order: txOutcome.result, txId: txOutcome.txId };
}

export async function fireKitchenOrderTicket(input: {
  orderId: string;
  ownerRestaurantIds: string[];
  actor: string;
}): Promise<{ order: TableOrder; ticket: KitchenTicket; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction(
    'pos.fire_kot',
    async (tx) => {
      const order = await tx.findOrderById(input.orderId);
      if (!order) throw new NotFoundError('Order not found.');
      if (!input.ownerRestaurantIds.includes(order.restaurantId)) {
        throw new AppError(403, 'RESTAURANT_ACCESS_DENIED', 'Cannot send KOT for another restaurant.');
      }
      if (order.status === 'PAID' || order.status === 'VOID') {
        throw new ConflictError(`Order ${order.orderNumber} is already closed.`);
      }

      const pending = order.items.filter((i) => !i.kotSent);
      if (pending.length === 0) {
        throw new ConflictError('No new items to send to the kitchen.', 'NO_PENDING_KOT_ITEMS');
      }

      const nextBatch = order.currentKotBatch + 1;
      const nowIso = new Date().toISOString();
      const nextItems = order.items.map((item) =>
        item.kotSent ? item : { ...item, kotSent: true, kotBatch: nextBatch }
      );

      const ticket: KitchenTicket = {
        id: `kot-${crypto.randomUUID().slice(0, 8)}`,
        ticketNumber: `KOT-${crypto.randomInt(100, 999)}`,
        orderId: order.id,
        restaurantId: order.restaurantId,
        tableId: order.tableId,
        tableCode: order.tableCode,
        batchNumber: nextBatch,
        status: 'NEW',
        items: pending.map((i) => ({
          menuItemId: i.menuItemId,
          name: i.name,
          quantity: i.quantity,
          isVeg: i.isVeg,
          note: i.note,
        })),
        createdAt: nowIso,
        startedAt: null,
        readyAt: null,
        servedAt: null,
      };
      await tx.insertKitchenTicket(ticket);

      const updatedOrder = await tx.updateOrderWithOCC(order.id, order.version, {
        items: nextItems,
        currentKotBatch: nextBatch,
      });

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: 'KOT_SENT_TO_KITCHEN',
        entityType: 'Table',
        entityId: order.tableId,
        actor: input.actor,
        isolationLevel: tx.isolationLevel,
        beforeState: { kotBatch: order.currentKotBatch },
        afterState: { kotBatch: nextBatch, ticketNumber: ticket.ticketNumber, itemCount: pending.length },
        metadata: { orderId: order.id },
        createdAt: nowIso,
      });

      return { order: updatedOrder, ticket };
    },
    { lockKeys: [`pos:order:${input.orderId}`] }
  );

  return { ...txOutcome.result, txId: txOutcome.txId };
}

export async function updateOrderCharges(input: {
  orderId: string;
  expectedVersion: number;
  discountPercent: number;
  serviceChargePercent: number;
  markBillRequested?: boolean;
  ownerRestaurantIds: string[];
}): Promise<{ order: TableOrder; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction(
    'pos.update_charges',
    async (tx) => {
      const order = await tx.findOrderById(input.orderId);
      if (!order) throw new NotFoundError('Order not found.');
      if (!input.ownerRestaurantIds.includes(order.restaurantId)) {
        throw new AppError(403, 'RESTAURANT_ACCESS_DENIED', 'Cannot edit bill for another restaurant.');
      }
      if (order.status === 'PAID' || order.status === 'VOID') {
        throw new ConflictError(`Order ${order.orderNumber} is already closed.`);
      }

      const totals = recalculateOrderTotals({
        items: order.items,
        discountPercent: input.discountPercent,
        serviceChargePercent: input.serviceChargePercent,
      });

      return tx.updateOrderWithOCC(order.id, input.expectedVersion, {
        discountPercent: input.discountPercent,
        serviceChargePercent: input.serviceChargePercent,
        status: input.markBillRequested ? 'BILL_REQUESTED' : order.status,
        ...totals,
      });
    },
    { lockKeys: [`pos:order:${input.orderId}`] }
  );

  return { order: txOutcome.result, txId: txOutcome.txId };
}

export async function settleTableOrder(input: {
  orderId: string;
  expectedVersion: number;
  paymentMethod: PaymentMethod;
  ownerRestaurantIds: string[];
  actor: string;
}): Promise<{ order: TableOrder; completedReservationId: string | null; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction(
    'pos.settle_bill',
    async (tx) => {
      const order = await tx.findOrderById(input.orderId);
      if (!order) throw new NotFoundError('Order not found.');
      if (!input.ownerRestaurantIds.includes(order.restaurantId)) {
        throw new AppError(403, 'RESTAURANT_ACCESS_DENIED', 'Cannot settle bills for another restaurant.');
      }
      if (order.status === 'PAID') {
        throw new ConflictError(`Order ${order.orderNumber} is already paid.`);
      }
      if (order.items.length === 0) {
        throw new ConflictError('Add at least one item before settling the bill.', 'EMPTY_ORDER');
      }

      const nowIso = new Date().toISOString();
      const totals = recalculateOrderTotals({
        items: order.items,
        discountPercent: order.discountPercent,
        serviceChargePercent: order.serviceChargePercent,
      });

      const paidOrder = await tx.updateOrderWithOCC(order.id, input.expectedVersion, {
        ...totals,
        status: 'PAID',
        paymentMethod: input.paymentMethod,
        paidAt: nowIso,
      });

      // Automatically complete the linked reservation inside the same ACID transaction
      let completedReservationId: string | null = null;
      if (order.reservationId) {
        const res = await tx.findReservationById(order.reservationId);
        if (res && (res.status === 'SEATED' || res.status === 'CONFIRMED')) {
          await tx.updateReservationWithOCC(res.id, res.version, {
            status: 'COMPLETED',
            completedAt: nowIso,
            txId: tx.txId,
          });
          completedReservationId = res.id;
        }
      }

      await tx.insertAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 8)}`,
        txId: tx.txId,
        attempt: tx.attempt,
        action: 'BILL_SETTLED',
        entityType: 'Table',
        entityId: order.tableId,
        actor: input.actor,
        isolationLevel: tx.isolationLevel,
        beforeState: { status: order.status, version: order.version },
        afterState: {
          status: 'PAID',
          orderNumber: paidOrder.orderNumber,
          paymentMethod: input.paymentMethod,
          grandTotal: paidOrder.grandTotal,
        },
        metadata: { orderId: paidOrder.id, completedReservationId },
        createdAt: nowIso,
      });

      return { order: paidOrder, completedReservationId };
    },
    { lockKeys: [`pos:order:${input.orderId}`] }
  );

  return { ...txOutcome.result, txId: txOutcome.txId };
}

export async function advanceKitchenTicketStatus(input: {
  ticketId: string;
  status: KotStatus;
  ownerRestaurantIds: string[];
}): Promise<{ ticket: KitchenTicket; txId: string }> {
  const db = getDb();
  const txOutcome = await db.runInTransaction('kot.update_status', async (tx) => {
    const ticket = await tx.findKitchenTicketById(input.ticketId);
    if (!ticket) throw new NotFoundError('Kitchen ticket not found.');
    if (!input.ownerRestaurantIds.includes(ticket.restaurantId)) {
      throw new AppError(403, 'RESTAURANT_ACCESS_DENIED', 'Cannot update kitchen tickets for another restaurant.');
    }
    const nowIso = new Date().toISOString();
    const patch: Partial<KitchenTicket> = { status: input.status };
    if (input.status === 'PREPARING' && !ticket.startedAt) patch.startedAt = nowIso;
    if (input.status === 'READY' && !ticket.readyAt) patch.readyAt = nowIso;
    if (input.status === 'SERVED' && !ticket.servedAt) patch.servedAt = nowIso;
    return tx.updateKitchenTicket(ticket.id, patch);
  });

  return { ticket: txOutcome.result, txId: txOutcome.txId };
}

export async function getShiftReport(restaurantId: string, date: string) {
  const db = getDb();
  return db.readOnly(async (tx) => {
    const orders = await tx.listOrders(restaurantId);
    const reservations = await tx.listReservations({ restaurantId, date });
    const tickets = await tx.listKitchenTickets(restaurantId);

    const dayPaidOrders = orders.filter(
      (o) => o.status === 'PAID' && (o.paidAt || o.createdAt).startsWith(date)
    );
    const openOrders = orders.filter((o) => o.status === 'OPEN' || o.status === 'BILL_REQUESTED');

    const totalRevenue = Math.round(dayPaidOrders.reduce((s, o) => s + o.grandTotal, 0));
    const totalGst = round2(
      dayPaidOrders.reduce((s, o) => s + o.cgstAmount + o.sgstAmount, 0)
    );
    const totalDiscounts = round2(dayPaidOrders.reduce((s, o) => s + o.discountAmount, 0));
    const pendingBillValue = Math.round(openOrders.reduce((s, o) => s + o.grandTotal, 0));
    const paidBillCount = dayPaidOrders.length;
    const avgCheck = paidBillCount > 0 ? Math.round(totalRevenue / paidBillCount) : 0;

    const paymentSplit: Record<PaymentMethod, number> = { UPI: 0, CARD: 0, CASH: 0 };
    const dishMap = new Map<string, { name: string; qty: number; revenue: number; isVeg: boolean }>();

    for (const o of dayPaidOrders) {
      if (o.paymentMethod) {
        paymentSplit[o.paymentMethod] += o.grandTotal;
      }
      for (const it of o.items) {
        const cur = dishMap.get(it.menuItemId) || {
          name: it.name,
          qty: 0,
          revenue: 0,
          isVeg: it.isVeg,
        };
        cur.qty += it.quantity;
        cur.revenue += it.unitPrice * it.quantity;
        dishMap.set(it.menuItemId, cur);
      }
    }

    const topDishes = Array.from(dishMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    const activeCovers = reservations
      .filter((r) => r.status === 'CONFIRMED' || r.status === 'SEATED' || r.status === 'COMPLETED')
      .reduce((s, r) => s + r.partySize, 0);

    const sourceMap = new Map<string, number>();
    for (const r of reservations) {
      if (r.status === 'CANCELLED' || r.status === 'EXPIRED') continue;
      sourceMap.set(r.source, (sourceMap.get(r.source) || 0) + 1);
    }
    const bookingSources = Array.from(sourceMap.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count);

    const activeKots = tickets.filter((t) => t.status !== 'SERVED').length;

    return {
      date,
      totalRevenue,
      pendingBillValue,
      paidBillCount,
      openTableCount: openOrders.length,
      avgCheck,
      totalGst,
      totalDiscounts,
      activeCovers,
      activeKots,
      totalBookings: reservations.filter((r) => r.status !== 'CANCELLED' && r.status !== 'EXPIRED').length,
      paymentSplit,
      topDishes,
      bookingSources,
      recentBills: dayPaidOrders.slice(0, 10),
    };
  });
}
