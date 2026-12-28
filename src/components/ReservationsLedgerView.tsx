import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiClientError } from '../services/api';
import type { Reservation, ReservationStatus, Restaurant, TableEntity } from '../types/domain';

interface ReservationsLedgerViewProps {
  restaurantId: string;
  refreshToken: number;
  onChanged: () => Promise<void>;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

const STATUS_FILTERS: Array<{ value: ReservationStatus | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'HELD', label: 'Held' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'SEATED', label: 'Seated' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'EXPIRED', label: 'Expired' },
];

const STATUS_TEXT_COLOR: Record<ReservationStatus, string> = {
  HELD: 'text-amber-700 font-medium',
  CONFIRMED: 'text-[#0F4C5C] font-medium',
  SEATED: 'text-blue-700 font-medium',
  COMPLETED: 'text-slate-600',
  CANCELLED: 'text-red-700',
  EXPIRED: 'text-slate-500',
};

export function ReservationsLedgerView({
  restaurantId,
  refreshToken,
  onChanged,
  onNotify,
}: ReservationsLedgerViewProps) {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [tables, setTables] = useState<TableEntity[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [statusFilter, setStatusFilter] = useState<ReservationStatus | ''>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Reservation | null>(null);
  const [rescheduleTableId, setRescheduleTableId] = useState('');
  const [rescheduleSlot, setRescheduleSlot] = useState('');
  const [busy, setBusy] = useState(false);

  const loadLedger = async () => {
    setLoading(true);
    try {
      const data = await api.getReservations({
        restaurantId,
        status: statusFilter,
        search,
      });
      setReservations(data.reservations);
      setTables(data.tables);
      setRestaurants(data.restaurants);
      if (selected) {
        const updated = data.reservations.find((r) => r.id === selected.id) || null;
        setSelected(updated);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load ledger.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLedger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, statusFilter, refreshToken]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadLedger();
    }, 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const tableById = new Map(tables.map((t) => [t.id, t]));
  const currentRestaurant = restaurants.find((r) => r.id === restaurantId);
  const restaurantTables = tables.filter((t) => t.restaurantId === restaurantId);

  const openDetail = (r: Reservation) => {
    setSelected(r);
    setRescheduleTableId(r.tableId);
    setRescheduleSlot(r.slotTime);
  };

  const handleAction = async (
    action: 'confirm' | 'seat' | 'complete' | 'cancel',
    overrideVersion?: number
  ) => {
    if (!selected) return;
    setBusy(true);
    try {
      const versionToUse = overrideVersion ?? selected.version;
      const res = await api.transitionReservation(
        selected.id,
        action,
        versionToUse,
        overrideVersion ? 'Simulated stale OCC write' : 'Ledger detail action'
      );
      onNotify(
        'success',
        `${res.reservation.confirmationCode} → ${res.reservation.status} (v${res.reservation.version}) · tx ${res.txId}`
      );
      setSelected(res.reservation);
      await loadLedger();
      await onChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        onNotify('error', `HTTP ${err.status} ${err.code}: ${err.message}`);
      } else {
        onNotify('error', 'Action failed.');
      }
      await loadLedger();
    } finally {
      setBusy(false);
    }
  };

  const handleReschedule = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const res = await api.rescheduleReservation(selected.id, {
        expectedVersion: selected.version,
        targetTableId: rescheduleTableId,
        targetDate: selected.date,
        targetSlotTime: rescheduleSlot,
      });
      onNotify(
        'success',
        `Rescheduled ${res.reservation.confirmationCode} atomically to ${rescheduleSlot} (v${res.reservation.version}).`
      );
      setSelected(res.reservation);
      await loadLedger();
      await onChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        onNotify('error', `HTTP ${err.status} ${err.code}: ${err.message}`);
      } else {
        onNotify('error', 'Reschedule failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F4C5C]">Bookings</h1>
          <p className="text-xs text-stone-500">
            All walk-ins, phone reservations, and incoming online bookings for your restaurant.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search guest, code, or key…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
          />
        </div>
      </div>

      {/* Interactive Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.value || 'ALL'}
            type="button"
            onClick={() => setStatusFilter(f.value)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === f.value
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Table Container */}
        <div
          className={`overflow-hidden rounded-lg border border-slate-200 bg-white ${
            selected ? 'lg:col-span-2' : 'lg:col-span-3'
          }`}
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">From</th>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3 text-right">Guests</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Ver</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading && reservations.length === 0 ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={8} className="px-4 py-3.5">
                        <div className="h-4 animate-pulse rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))
                ) : reservations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      No reservations match the current filter.
                    </td>
                  </tr>
                ) : (
                  reservations.map((r) => {
                    const tbl = tableById.get(r.tableId);
                    const active = selected?.id === r.id;
                    return (
                      <tr
                        key={r.id}
                        onClick={() => openDetail(r)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {r.confirmationCode}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{r.guestName}</div>
                          <div className="text-[11px] text-slate-500">{r.guestEmail}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap font-medium">
                          {r.source || 'Phone'}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                          {tbl ? tbl.code : r.tableId}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {r.date} · {r.slotTime}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {r.partySize}
                        </td>
                        <td className={`px-4 py-3 whitespace-nowrap ${STATUS_TEXT_COLOR[r.status]}`}>
                          {r.status}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                          v{r.version}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Side Inspector Panel */}
        {selected && (
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <p className="font-mono text-xs text-slate-500">{selected.confirmationCode}</p>
                <h2 className="mt-0.5 text-base font-semibold text-slate-900">
                  {selected.guestName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close detail panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4 text-xs">
              <dl className="grid grid-cols-2 gap-y-2.5 text-slate-600">
                <dt>From</dt>
                <dd className="text-right font-medium text-[#0F4C5C]">{selected.source || 'Phone'}</dd>
                <dt>Status</dt>
                <dd className={`text-right ${STATUS_TEXT_COLOR[selected.status]}`}>{selected.status}</dd>
                <dt>Version</dt>
                <dd className="text-right font-mono font-semibold text-slate-900">v{selected.version}</dd>
                <dt>Party Size</dt>
                <dd className="text-right font-mono tabular-nums text-slate-900">{selected.partySize}</dd>
                <dt>Slot</dt>
                <dd className="text-right font-mono tabular-nums text-slate-900">
                  {selected.date} · {selected.slotTime}
                </dd>
                <dt>Phone</dt>
                <dd className="text-right font-mono tabular-nums text-slate-700">{selected.guestPhone}</dd>
                <dt>Idempotency Key</dt>
                <dd className="truncate text-right font-mono text-[11px] text-slate-500" title={selected.idempotencyKey}>
                  {selected.idempotencyKey}
                </dd>
              </dl>

              {selected.notes && (
                <div className="border-t border-slate-100 pt-3 text-slate-600">
                  <p className="font-medium text-slate-700">Notes</p>
                  <p className="mt-1">{selected.notes}</p>
                </div>
              )}

              <div className="space-y-2 border-t border-slate-200 pt-4">
                <p className="font-medium text-slate-700">Lifecycle Transitions</p>
                <div className="flex flex-wrap gap-2">
                  {selected.status === 'HELD' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAction('confirm')}
                      className="rounded-md bg-[#0F4C5C] px-3 py-1.5 font-medium text-white hover:bg-[#0A3642] disabled:opacity-60"
                    >
                      Confirm Hold
                    </button>
                  )}
                  {selected.status === 'CONFIRMED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAction('seat')}
                      className="rounded-md bg-blue-700 px-3 py-1.5 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                    >
                      Seat Guests
                    </button>
                  )}
                  {selected.status === 'SEATED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAction('complete')}
                      className="rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      Complete
                    </button>
                  )}
                  {(selected.status === 'HELD' || selected.status === 'CONFIRMED') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAction('cancel')}
                      className="rounded-md border border-red-200 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                {(selected.status === 'HELD' || selected.status === 'CONFIRMED') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleAction(selected.status === 'HELD' ? 'confirm' : 'seat', Math.max(0, selected.version - 1))
                    }
                    className="mt-2 w-full rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-left font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                  >
                    Test OCC Stale Write (send expectedVersion v{Math.max(0, selected.version - 1)})
                  </button>
                )}
              </div>

              {(selected.status === 'HELD' || selected.status === 'CONFIRMED') && currentRestaurant && (
                <div className="space-y-2.5 border-t border-slate-200 pt-4">
                  <p className="font-medium text-slate-700">Atomic Reschedule (Move Lock)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={rescheduleTableId}
                      onChange={(e) => setRescheduleTableId(e.target.value)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      {restaurantTables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.code} ({t.minCapacity}–{t.capacity})
                        </option>
                      ))}
                    </select>
                    <select
                      value={rescheduleSlot}
                      onChange={(e) => setRescheduleSlot(e.target.value)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                    >
                      {currentRestaurant.openSlots.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReschedule}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Move Reservation Atomically
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
