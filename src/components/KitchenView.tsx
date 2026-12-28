import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ChefHat, Clock, Flame } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import type { KitchenTicket, KotStatus, Restaurant } from '../types/domain';

interface KitchenViewProps {
  restaurant: Restaurant | null;
  refreshToken: number;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

function elapsedMinutes(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
}

export function KitchenView({ restaurant, refreshToken, onNotify }: KitchenViewProps) {
  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [showServed, setShowServed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [, setTick] = useState(0);

  const loadTickets = useCallback(async () => {
    if (!restaurant?.id) return;
    try {
      const res = await api.getKitchenTickets(restaurant.id, showServed);
      setTickets(res.tickets);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load kitchen queue.');
    } finally {
      setLoading(false);
    }
  }, [restaurant?.id, showServed, onNotify]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets, refreshToken]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);

  const handleAdvance = async (ticket: KitchenTicket, nextStatus: KotStatus) => {
    try {
      const res = await api.updateKotStatus(ticket.id, nextStatus);
      setTickets((prev) =>
        showServed
          ? prev.map((t) => (t.id === ticket.id ? res.ticket : t))
          : prev
              .map((t) => (t.id === ticket.id ? res.ticket : t))
              .filter((t) => t.status !== 'SERVED')
      );
      onNotify('success', `${ticket.ticketNumber} (Table ${ticket.tableCode}) → ${nextStatus}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update ticket.');
    }
  };

  if (!restaurant) return null;

  const counts = {
    NEW: tickets.filter((t) => t.status === 'NEW').length,
    PREPARING: tickets.filter((t) => t.status === 'PREPARING').length,
    READY: tickets.filter((t) => t.status === 'READY').length,
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F4C5C]">Kitchen Queue (KOT)</h1>
          <p className="text-xs text-stone-600">
            Live cooking tickets sent from POS — oldest first with prep timers.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="font-mono font-medium text-amber-800">{counts.NEW} New</span>
          <span className="font-mono font-medium text-indigo-800">
            {counts.PREPARING} Cooking
          </span>
          <span className="font-mono font-medium text-emerald-800">{counts.READY} Ready</span>
          <label className="flex cursor-pointer items-center gap-1.5 text-stone-600">
            <input
              type="checkbox"
              checked={showServed}
              onChange={(e) => setShowServed(e.target.checked)}
              className="accent-[#0F4C5C]"
            />
            Show served
          </label>
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-[#E7DFD1] bg-white p-10 text-center text-xs text-stone-500">
          Loading kitchen display…
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-xl border border-[#E7DFD1] bg-white p-12 text-center">
          <ChefHat className="mx-auto h-9 w-9 text-stone-300" />
          <p className="mt-3 text-sm font-medium text-stone-900">Kitchen pass is clear</p>
          <p className="mt-1 text-xs text-stone-500">
            Send an order from POS &amp; Billing and tickets will pop up here live.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence mode="popLayout">
            {tickets.map((t) => {
              const mins = elapsedMinutes(t.createdAt);
              const late = t.status !== 'SERVED' && mins >= 20;
              const warm = t.status !== 'SERVED' && mins >= 10 && !late;

              return (
                <motion.div
                  layout
                  key={t.id}
                  initial={{ opacity: 0, scale: 0.92, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.88, y: -12 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 26 }}
                  whileHover={{ y: -3 }}
                  className={`flex flex-col justify-between overflow-hidden rounded-xl border bg-white ${
                    t.status === 'READY'
                      ? 'border-emerald-300'
                      : late
                        ? 'border-rose-300'
                        : t.status === 'PREPARING'
                          ? 'border-indigo-200'
                          : 'border-amber-300'
                  }`}
                >
                <div>
                  <div
                    className={`flex items-center justify-between px-4 py-3 ${
                      t.status === 'READY'
                        ? 'bg-emerald-50'
                        : late
                          ? 'bg-rose-50'
                          : t.status === 'PREPARING'
                            ? 'bg-indigo-50'
                            : 'bg-amber-50'
                    }`}
                  >
                    <div>
                      <span className="font-mono text-sm font-bold text-[#0F4C5C]">
                        Table {t.tableCode}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-stone-600">
                        {t.ticketNumber} · Batch {t.batchNumber}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                        late
                          ? 'text-rose-700'
                          : warm
                            ? 'text-amber-800'
                            : 'text-stone-600'
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {mins}m
                    </span>
                  </div>

                  <div className="divide-y divide-[#EFE9DD] px-4 py-2">
                    {t.items.map((item, idx) => (
                      <div key={`${item.menuItemId}-${idx}`} className="py-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-2 w-2 rounded-full ${
                                item.isVeg ? 'bg-emerald-700' : 'bg-rose-700'
                              }`}
                            />
                            <span className="font-semibold text-stone-900">{item.name}</span>
                          </div>
                          <span className="font-mono text-sm font-bold tabular-nums text-[#0F4C5C]">
                            ×{item.quantity}
                          </span>
                        </div>
                        {item.note && (
                          <p className="mt-1 pl-4 text-[11px] font-medium italic text-amber-800">
                            Note: {item.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#E7DFD1] p-3">
                  {t.status === 'NEW' && (
                    <button
                      type="button"
                      onClick={() => handleAdvance(t, 'PREPARING')}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-indigo-700 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
                    >
                      <Flame className="h-3.5 w-3.5" />
                      Start Cooking
                    </button>
                  )}
                  {t.status === 'PREPARING' && (
                    <button
                      type="button"
                      onClick={() => handleAdvance(t, 'READY')}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Ready for Pass
                    </button>
                  )}
                  {t.status === 'READY' && (
                    <button
                      type="button"
                      onClick={() => handleAdvance(t, 'SERVED')}
                      className="w-full rounded-md bg-[#0F4C5C] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0A3642]"
                    >
                      Mark Served
                    </button>
                  )}
                  {t.status === 'SERVED' && (
                    <p className="py-1 text-center text-xs font-medium text-stone-400">Served</p>
                  )}
                </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
