import { motion } from 'framer-motion';
import {
  ChefHat,
  CreditCard,
  Minus,
  Plus,
  Printer,
  Search,
  Smartphone,
  Banknote,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '../services/api';
import type {
  AvailabilityPayload,
  MenuCategory,
  MenuItem,
  PaymentMethod,
  Restaurant,
  TableEntity,
  TableOrder,
} from '../types/domain';

interface PosViewProps {
  restaurant: Restaurant | null;
  availability: AvailabilityPayload | null;
  initialTableId?: string | null;
  refreshToken: number;
  onChanged: () => Promise<void>;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

const CATEGORIES: Array<'All' | MenuCategory> = [
  'All',
  'Starters',
  'Mains',
  'Breads & Rice',
  'Drinks',
  'Desserts',
];

const CAT_COLORS: Record<'All' | MenuCategory, { active: string; bar: string }> = {
  All: { active: 'bg-gradient-to-r from-[#0F4C5C] to-[#0D9488] text-white', bar: 'from-[#0F4C5C] to-[#0D9488]' },
  Starters: { active: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white', bar: 'from-amber-400 to-orange-500' },
  Mains: { active: 'bg-gradient-to-r from-[#C2410C] to-rose-600 text-white', bar: 'from-[#C2410C] to-rose-500' },
  'Breads & Rice': { active: 'bg-gradient-to-r from-yellow-600 to-amber-500 text-white', bar: 'from-yellow-500 to-amber-500' },
  Drinks: { active: 'bg-gradient-to-r from-indigo-600 to-sky-500 text-white', bar: 'from-indigo-500 to-sky-400' },
  Desserts: { active: 'bg-gradient-to-r from-pink-600 to-rose-500 text-white', bar: 'from-pink-500 to-rose-400' },
};

function VegDot({ isVeg }: { isVeg: boolean }) {
  return (
    <span
      title={isVeg ? 'Veg' : 'Non-Veg'}
      className={`inline-flex h-3 w-3 shrink-0 items-center justify-center rounded-[2px] border ${
        isVeg ? 'border-emerald-700' : 'border-rose-700'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${isVeg ? 'bg-emerald-700' : 'bg-rose-700'}`}
      />
    </span>
  );
}

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function PosView({
  restaurant,
  availability,
  initialTableId,
  refreshToken,
  onChanged,
  onNotify,
}: PosViewProps) {
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<TableOrder[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [activeOrder, setActiveOrder] = useState<TableOrder | null>(null);
  const [category, setCategory] = useState<'All' | MenuCategory>('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Payment modal & receipt preview
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [receiptOrder, setReceiptOrder] = useState<TableOrder | null>(null);

  // Quick note editing
  const [itemNoteDraft, setItemNoteDraft] = useState('');

  // Menu management modal (Add dish / 86 sold out)
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<MenuCategory>('Mains');
  const [newPrice, setNewPrice] = useState('350');
  const [newVeg, setNewVeg] = useState(true);
  const [newDesc, setNewDesc] = useState('');

  const tables = useMemo(() => availability?.tables || [], [availability]);

  const loadPosData = useCallback(async () => {
    if (!restaurant?.id) return;
    try {
      const [menuRes, orderRes] = await Promise.all([
        api.getMenu(restaurant.id),
        api.getOrders(restaurant.id),
      ]);
      setMenu(menuRes.items);
      const openList = orderRes.orders.filter(
        (o) => o.status === 'OPEN' || o.status === 'BILL_REQUESTED'
      );
      setOrders(openList);
      setActiveOrder((prev) => {
        const targetTbl = selectedTableId || initialTableId || prev?.tableId;
        if (!targetTbl) return null;
        return openList.find((o) => o.tableId === targetTbl) || null;
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load POS data.');
    }
  }, [restaurant?.id, selectedTableId, initialTableId, onNotify]);

  useEffect(() => {
    loadPosData();
  }, [loadPosData, refreshToken]);

  useEffect(() => {
    if (initialTableId) {
      setSelectedTableId(initialTableId);
    } else if (!selectedTableId && tables.length > 0) {
      setSelectedTableId(tables[0].id);
    }
  }, [initialTableId, tables, selectedTableId]);

  useEffect(() => {
    if (!selectedTableId) {
      setActiveOrder(null);
      return;
    }
    const found = orders.find((o) => o.tableId === selectedTableId) || null;
    setActiveOrder(found);
  }, [selectedTableId, orders]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (vegOnly && !item.isVeg) return false;
      if (q && !`${item.name} ${item.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menu, category, vegOnly, search]);

  if (!restaurant) return null;

  const selectedTable: TableEntity | null =
    tables.find((t) => t.id === selectedTableId) || null;

  const findReservationForTable = (tableId: string) => {
    const row = availability?.slotMatrix.find((r) => r.table.id === tableId);
    if (!row) return null;
    const seated = row.slots.find((s) => s.reservation?.status === 'SEATED')?.reservation;
    if (seated) return seated;
    return row.slots.find((s) => s.reservation?.status === 'CONFIRMED')?.reservation || null;
  };

  const ensureOrder = async (): Promise<TableOrder | null> => {
    if (activeOrder) return activeOrder;
    if (!selectedTable) return null;
    const linked = findReservationForTable(selectedTable.id);
    const res = await api.openOrder({
      restaurantId: restaurant.id,
      tableId: selectedTable.id,
      reservationId: linked?.id || null,
      guestName: linked?.guestName || `Walk-in · ${selectedTable.code}`,
      partySize: linked?.partySize || Math.min(2, selectedTable.capacity),
    });
    setActiveOrder(res.order);
    setOrders((prev) =>
      prev.some((o) => o.id === res.order.id)
        ? prev.map((o) => (o.id === res.order.id ? res.order : o))
        : [res.order, ...prev]
    );
    await onChanged();
    return res.order;
  };

  const handleAddDish = async (item: MenuItem) => {
    if (!selectedTable || !item.isAvailable || busy) return;
    setBusy(true);
    try {
      const order = await ensureOrder();
      if (!order) return;
      const res = await api.addOrderItem(order.id, {
        menuItemId: item.id,
        quantity: 1,
        note: itemNoteDraft.trim(),
      });
      setItemNoteDraft('');
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : 'Could not add dish.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeQty = async (itemId: string, nextQty: number) => {
    if (!activeOrder || busy) return;
    setBusy(true);
    try {
      const res = await api.updateOrderItemQty(activeOrder.id, itemId, { quantity: nextQty });
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : 'Could not update item.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendKot = async () => {
    if (!activeOrder || busy) return;
    setBusy(true);
    try {
      const res = await api.sendOrderKot(activeOrder.id);
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      onNotify(
        'success',
        `Sent ${res.ticket.ticketNumber} (${res.ticket.items.length} items) to Kitchen for Table ${res.order.tableCode}.`
      );
      await onChanged();
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : 'Could not send KOT.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCharges = async (discountPercent: number, serviceChargePercent: number) => {
    if (!activeOrder || busy) return;
    setBusy(true);
    try {
      const res = await api.updateOrderCharges(activeOrder.id, {
        expectedVersion: activeOrder.version,
        discountPercent,
        serviceChargePercent,
      });
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : 'Could not update bill.');
    } finally {
      setBusy(false);
    }
  };

  const handleSettle = async () => {
    if (!activeOrder || busy) return;
    setBusy(true);
    try {
      const res = await api.settleOrder(activeOrder.id, {
        expectedVersion: activeOrder.version,
        paymentMethod: payMethod,
      });
      setPayOpen(false);
      setReceiptOrder(res.order);
      setActiveOrder(null);
      setOrders((prev) => prev.filter((o) => o.id !== res.order.id));
      onNotify(
        'success',
        `Paid ${formatInr(res.order.grandTotal)} via ${payMethod} for Table ${res.order.tableCode}. Table cleared.`
      );
      await onChanged();
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : 'Could not settle bill.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedMenu = async () => {
    setBusy(true);
    try {
      const res = await api.seedStarterMenu(restaurant.id);
      setMenu(res.items);
      onNotify('success', `Loaded ${res.items.length} starter dishes.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load starter menu.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle86 = async (item: MenuItem) => {
    try {
      const res = await api.updateMenuItem(item.id, { isAvailable: !item.isAvailable });
      setMenu((prev) => prev.map((m) => (m.id === item.id ? res.item : m)));
      onNotify(
        'success',
        res.item.isAvailable
          ? `${res.item.name} is back in stock.`
          : `Marked ${res.item.name} as sold out (86).`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update item.');
    }
  };

  const handleCreateMenuItem = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createMenuItem({
        restaurantId: restaurant.id,
        name: newName.trim(),
        category: newCat,
        price: Number(newPrice),
        isVeg: newVeg,
        description: newDesc.trim(),
      });
      setMenu((prev) => [...prev, res.item]);
      setNewName('');
      setNewDesc('');
      onNotify('success', `Added ${res.item.name} (${formatInr(res.item.price)}) to menu.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add dish.');
    }
  };

  const handleDeleteMenuItem = async (id: string) => {
    try {
      await api.deleteMenuItem(id);
      setMenu((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not delete dish.');
    }
  };

  const unsentCount = activeOrder ? activeOrder.items.filter((i) => !i.kotSent).length : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F4C5C]">POS &amp; Billing</h1>
          <p className="text-xs text-stone-600">
            Pick a table, tap dishes, send KOT to the kitchen, and settle GST bills in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMenuModalOpen(true)}
          className="rounded-md border border-[#D6CCBA] bg-white px-3.5 py-2 text-xs font-medium text-stone-800 hover:bg-[#FAF7F2] whitespace-nowrap shrink-0"
        >
          Manage Menu &amp; 86 Stock
        </button>
      </div>

      {/* Table Strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tables.map((table) => {
          const order = orders.find((o) => o.tableId === table.id);
          const selected = selectedTableId === table.id;
          const res = findReservationForTable(table.id);
          return (
            <motion.button
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              key={table.id}
              type="button"
              onClick={() => setSelectedTableId(table.id)}
              className={`min-w-[120px] shrink-0 rounded-xl border px-3 py-2.5 text-left transition-all shadow-sm ${
                selected
                  ? 'border-[#C2410C] bg-gradient-to-br from-orange-50 via-amber-50 to-white ring-2 ring-[#C2410C]/35'
                  : order
                    ? 'border-indigo-300 bg-gradient-to-br from-indigo-50 to-white hover:border-indigo-400'
                    : res
                      ? 'border-teal-200 bg-gradient-to-br from-teal-50/70 to-white'
                      : 'border-[#E7DFD1] bg-white hover:border-teal-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-bold text-[#0F4C5C]">{table.code}</span>
                <span
                  className={`text-[10px] font-semibold ${
                    order ? 'text-indigo-700' : res ? 'text-teal-700' : 'text-stone-400'
                  }`}
                >
                  {order ? 'OPEN' : res ? res.status : 'FREE'}
                </span>
              </div>
              <p className="mt-1 truncate text-[11px] text-stone-600">
                {order
                  ? `${formatInr(order.grandTotal)} · ${order.items.length} itm`
                  : res
                    ? res.guestName
                    : `${table.capacity} seats`}
              </p>
            </motion.button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Menu Browser */}
        <div className="space-y-3 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes…"
                className="w-full rounded-md border border-[#D6CCBA] bg-white py-2 pl-9 pr-3 text-xs text-stone-900 focus:border-[#0F4C5C] focus:outline-none"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#D6CCBA] bg-white px-3 py-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-700"
              />
              Veg only
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => (
              <motion.button
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.95 }}
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                  category === c
                    ? `${CAT_COLORS[c].active} shadow-sm`
                    : 'border border-[#E7DFD1] bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {c}
              </motion.button>
            ))}
          </div>

          {/* Optional note applied to next added item */}
          <input
            type="text"
            value={itemNoteDraft}
            onChange={(e) => setItemNoteDraft(e.target.value)}
            placeholder="Kitchen note for next tap (e.g. less spicy, Jain, no onion)…"
            className="w-full rounded-md border border-dashed border-[#D6CCBA] bg-white px-3 py-1.5 text-xs text-stone-700 focus:border-[#0F4C5C] focus:outline-none"
          />

          {menu.length === 0 ? (
            <div className="rounded-lg border border-[#E7DFD1] bg-white p-8 text-center">
              <p className="text-sm font-medium text-stone-900">No dishes on your menu yet</p>
              <p className="mt-1 text-xs text-stone-500">
                Load a 12-dish Indian starter menu in one tap, then edit prices anytime.
              </p>
              <button
                type="button"
                onClick={handleSeedMenu}
                className="mt-4 rounded-md bg-[#C2410C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9A3412]"
              >
                Load Starter Menu
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {filteredMenu.map((item, idx) => (
                <motion.button
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, delay: Math.min(0.3, idx * 0.025) }}
                  whileHover={item.isAvailable ? { y: -3, scale: 1.01 } : undefined}
                  whileTap={item.isAvailable ? { scale: 0.97 } : undefined}
                  key={item.id}
                  type="button"
                  disabled={!item.isAvailable || busy || !selectedTable}
                  onClick={() => handleAddDish(item)}
                  className={`flex flex-col justify-between overflow-hidden rounded-xl border text-left shadow-sm transition-colors ${
                    item.isAvailable
                      ? 'border-[#E7DFD1] bg-white hover:border-[#C2410C]'
                      : 'cursor-not-allowed border-stone-200 bg-stone-50 opacity-60'
                  }`}
                >
                  <div className={`h-1 w-full bg-gradient-to-r ${CAT_COLORS[item.category].bar}`} />
                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <VegDot isVeg={item.isVeg} />
                          <span className="text-sm font-semibold text-stone-900">{item.name}</span>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#0F4C5C] whitespace-nowrap">
                          {formatInr(item.price)}
                        </span>
                      </div>
                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] text-stone-500">
                          {item.description}
                        </p>
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-[11px]">
                      <span className="text-stone-400">{item.category}</span>
                      <span
                        className={
                          item.isAvailable
                            ? 'font-semibold text-[#C2410C]'
                            : 'font-semibold text-rose-700'
                        }
                      >
                        {item.isAvailable ? '+ Add' : 'Sold out (86)'}
                      </span>
                    </div>
                  </div>
                </motion.button>
              ))}
            </div>
          )}
        </div>

        {/* Running Table Check & GST Bill */}
        <div className="flex flex-col rounded-xl border border-[#E7DFD1] bg-white lg:col-span-5 h-fit">
          <div className="flex items-center justify-between border-b border-[#E7DFD1] bg-[#FAF7F2] px-5 py-3.5 rounded-t-xl">
            <div>
              <p className="text-sm font-semibold text-[#0F4C5C]">
                {selectedTable ? `Table ${selectedTable.code} · ${selectedTable.zone}` : 'Select a table'}
              </p>
              <p className="text-[11px] text-stone-500">
                {activeOrder
                  ? `${activeOrder.orderNumber} · ${activeOrder.guestName}`
                  : 'Tap any dish to open a new check'}
              </p>
            </div>
            {activeOrder && (
              <span className="font-mono text-xs font-medium text-indigo-700">
                v{activeOrder.version}
              </span>
            )}
          </div>

          <div className="max-h-[320px] divide-y divide-[#EFE9DD] overflow-y-auto px-5">
            {!activeOrder || activeOrder.items.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-500">
                No items on this table check yet.
              </div>
            ) : (
              activeOrder.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <VegDot isVeg={item.isVeg} />
                      <span className="truncate text-xs font-semibold text-stone-900">
                        {item.name}
                      </span>
                      {item.kotSent ? (
                        <span className="font-mono text-[10px] text-teal-700">KOT#{item.kotBatch}</span>
                      ) : (
                        <span className="font-mono text-[10px] font-medium text-amber-700">NEW</span>
                      )}
                    </div>
                    {item.note && (
                      <p className="mt-0.5 text-[11px] italic text-amber-800">{item.note}</p>
                    )}
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-stone-500">
                      {formatInr(item.unitPrice)} × {item.quantity} ={' '}
                      {formatInr(item.unitPrice * item.quantity)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleChangeQty(item.id, item.quantity - 1)}
                      className="rounded border border-stone-200 p-1 text-stone-600 hover:bg-stone-100"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-6 text-center font-mono text-xs font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleChangeQty(item.id, item.quantity + 1)}
                      className="rounded border border-stone-200 p-1 text-stone-600 hover:bg-stone-100"
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {activeOrder && activeOrder.items.length > 0 && (
            <div className="space-y-3 border-t border-[#E7DFD1] px-5 py-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-[11px] text-stone-500">Discount</span>
                  <select
                    value={activeOrder.discountPercent}
                    onChange={(e) =>
                      handleUpdateCharges(Number(e.target.value), activeOrder.serviceChargePercent)
                    }
                    className="w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                  >
                    <option value={0}>None</option>
                    <option value={5}>5% off</option>
                    <option value={10}>10% off</option>
                    <option value={15}>15% off</option>
                    <option value={20}>20% off</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] text-stone-500">Service Charge</span>
                  <select
                    value={activeOrder.serviceChargePercent}
                    onChange={(e) =>
                      handleUpdateCharges(activeOrder.discountPercent, Number(e.target.value))
                    }
                    className="w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                  >
                    <option value={0}>None (0%)</option>
                    <option value={5}>5%</option>
                    <option value={10}>10%</option>
                  </select>
                </label>
              </div>

              <div className="space-y-1 border-t border-[#EFE9DD] pt-3 tabular-nums">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span className="font-mono">{formatInr(activeOrder.subtotal)}</span>
                </div>
                {activeOrder.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount ({activeOrder.discountPercent}%)</span>
                    <span className="font-mono">-{formatInr(activeOrder.discountAmount)}</span>
                  </div>
                )}
                {activeOrder.serviceChargeAmount > 0 && (
                  <div className="flex justify-between text-stone-600">
                    <span>Service Charge ({activeOrder.serviceChargePercent}%)</span>
                    <span className="font-mono">₹{activeOrder.serviceChargeAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-stone-600">
                  <span>CGST (2.5%)</span>
                  <span className="font-mono">₹{activeOrder.cgstAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>SGST (2.5%)</span>
                  <span className="font-mono">₹{activeOrder.sgstAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-[#0F4C5C]">
                  <span>Total Payable</span>
                  <span className="font-mono">{formatInr(activeOrder.grandTotal)}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={busy || unsentCount === 0}
                  onClick={handleSendKot}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0F4C5C] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#0A3642] disabled:opacity-45 whitespace-nowrap"
                >
                  <ChefHat className="h-3.5 w-3.5" />
                  {unsentCount > 0 ? `Send KOT (${unsentCount})` : 'All Sent'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPayOpen(true)}
                  className="rounded-md bg-[#C2410C] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60 whitespace-nowrap"
                >
                  Collect Bill · {formatInr(activeOrder.grandTotal)}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Collect Payment Modal */}
      {payOpen && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E7DFD1] bg-white p-6">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#0F4C5C]">
                  Settle Table {activeOrder.tableCode}
                </h2>
                <p className="text-xs text-stone-500">
                  {activeOrder.orderNumber} · Clears table &amp; completes linked booking
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayOpen(false)}
                className="rounded p-1 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="my-5 rounded-lg bg-[#FAF7F2] px-4 py-4 text-center">
              <p className="text-xs text-stone-500">Grand Total (incl. 5% GST)</p>
              <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#0F4C5C]">
                {formatInr(activeOrder.grandTotal)}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'UPI', label: 'UPI / QR', icon: Smartphone },
                  { id: 'CARD', label: 'Card', icon: CreditCard },
                  { id: 'CASH', label: 'Cash', icon: Banknote },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPayMethod(id)}
                  className={`flex flex-col items-center gap-1.5 rounded-lg border py-3 text-xs font-semibold transition-colors ${
                    payMethod === id
                      ? 'border-[#C2410C] bg-[#FFF7ED] text-[#9A3412]'
                      : 'border-[#E7DFD1] bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSettle}
              className="mt-5 w-full rounded-md bg-[#C2410C] px-4 py-3 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60"
            >
              {busy ? 'Settling bill…' : `Mark Paid via ${payMethod} & Free Table`}
            </button>
          </div>
        </div>
      )}

      {/* GST Receipt Modal */}
      {receiptOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#E7DFD1] bg-white p-6">
            <div className="text-center border-b border-dashed border-stone-300 pb-4">
              <p className="font-display text-base font-bold text-[#0F4C5C]">{restaurant.name}</p>
              <p className="text-[11px] text-stone-500">
                {restaurant.neighborhood}, {restaurant.city}
              </p>
              <p className="mt-1 font-mono text-[11px] text-stone-600">
                TAX INVOICE · {receiptOrder.orderNumber}
              </p>
            </div>
            <div className="my-3 space-y-1.5 text-xs">
              {receiptOrder.items.map((it) => (
                <div key={it.id} className="flex justify-between">
                  <span className="text-stone-700">
                    {it.quantity}× {it.name}
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatInr(it.unitPrice * it.quantity)}
                  </span>
                </div>
              ))}
            </div>
            <div className="space-y-1 border-t border-dashed border-stone-300 pt-3 text-xs tabular-nums">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span className="font-mono">{formatInr(receiptOrder.subtotal)}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>CGST 2.5% + SGST 2.5%</span>
                <span className="font-mono">
                  ₹{(receiptOrder.cgstAmount + receiptOrder.sgstAmount).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between pt-1 text-sm font-bold text-[#0F4C5C]">
                <span>Paid ({receiptOrder.paymentMethod})</span>
                <span className="font-mono">{formatInr(receiptOrder.grandTotal)}</span>
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="flex-1 rounded-md bg-[#0F4C5C] px-3 py-2 text-xs font-medium text-white hover:bg-[#0A3642]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Menu & 86 Stock Modal */}
      {menuModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-stone-950/50 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-[#E7DFD1] bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E7DFD1] bg-[#FAF7F2] px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-[#0F4C5C]">Menu &amp; Stock Control</h2>
                <p className="text-xs text-stone-500">
                  Add dishes or mark items Sold Out (86) during dinner rush.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuModalOpen(false)}
                className="rounded p-1.5 text-stone-500 hover:bg-stone-200/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateMenuItem}
              className="grid grid-cols-1 gap-3 border-b border-[#E7DFD1] p-5 sm:grid-cols-6"
            >
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Dish name"
                required
                className="rounded-md border border-stone-300 px-3 py-2 text-xs sm:col-span-2"
              />
              <select
                value={newCat}
                onChange={(e) => setNewCat(e.target.value as MenuCategory)}
                className="rounded-md border border-stone-300 bg-white px-2 py-2 text-xs"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="Price ₹"
                required
                className="rounded-md border border-stone-300 px-3 py-2 text-xs tabular-nums"
              />
              <label className="flex items-center gap-1.5 px-1 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={newVeg}
                  onChange={(e) => setNewVeg(e.target.checked)}
                  className="accent-emerald-700"
                />
                Veg
              </label>
              <button
                type="submit"
                className="rounded-md bg-[#C2410C] px-3 py-2 text-xs font-semibold text-white hover:bg-[#9A3412]"
              >
                Add Dish
              </button>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Short description (optional)"
                className="rounded-md border border-stone-300 px-3 py-1.5 text-xs sm:col-span-6"
              />
            </form>

            <div className="max-h-[340px] divide-y divide-[#EFE9DD] overflow-y-auto px-5">
              {menu.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <VegDot isVeg={item.isVeg} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-stone-900">{item.name}</p>
                      <p className="text-[11px] text-stone-500">
                        {item.category} · {formatInr(item.price)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggle86(item)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                        item.isAvailable
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                    >
                      {item.isAvailable ? 'In Stock' : 'Sold Out (86)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMenuItem(item.id)}
                      className="rounded p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
