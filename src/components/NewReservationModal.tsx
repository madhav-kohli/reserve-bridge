import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '../services/api';
import type { BookingSource, Reservation, Restaurant, TableEntity } from '../types/domain';

interface NewReservationModalProps {
  open: boolean;
  restaurant: Restaurant | null;
  tables: TableEntity[];
  defaultDate: string;
  defaultTableId?: string;
  defaultSlotTime?: string;
  onClose: () => void;
  onCreated: (reservation: Reservation, txId: string, replayed: boolean) => void;
}

function makeKey() {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `rb-ui-${rand}`;
}

export function NewReservationModal({
  open,
  restaurant,
  tables,
  defaultDate,
  defaultTableId,
  defaultSlotTime,
  onClose,
  onCreated,
}: NewReservationModalProps) {
  const [tableId, setTableId] = useState(defaultTableId || tables[0]?.id || '');
  const [date, setDate] = useState(defaultDate);
  const [slotTime, setSlotTime] = useState(defaultSlotTime || restaurant?.openSlots[0] || '19:00');
  const [partySize, setPartySize] = useState(2);
  const [source, setSource] = useState<BookingSource>('Phone');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(makeKey());
  const [confirmImmediately, setConfirmImmediately] = useState(false);
  const [simulateTransientFault, setSimulateTransientFault] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTableId(defaultTableId || tables[0]?.id || '');
    setDate(defaultDate);
    setSlotTime(defaultSlotTime || restaurant?.openSlots[0] || '19:00');
    setError(null);
    setIdempotencyKey(makeKey());
    const chosenTable = tables.find((t) => t.id === (defaultTableId || tables[0]?.id));
    if (chosenTable) {
      setPartySize(Math.min(Math.max(chosenTable.minCapacity, 2), chosenTable.capacity));
    }
  }, [open, defaultTableId, defaultSlotTime, defaultDate, restaurant, tables]);

  if (!open || !restaurant) return null;

  const selectedTable = tables.find((t) => t.id === tableId);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const held = await api.holdReservation(
        {
          restaurantId: restaurant.id,
          tableId,
          date,
          slotTime,
          partySize,
          guestName,
          guestEmail,
          guestPhone,
          notes,
          source,
          idempotencyKey,
          simulateTransientFault,
        },
        idempotencyKey
      );

      let finalReservation = held.reservation;
      let txId = held.txId;
      if (confirmImmediately && !held.replayed && held.reservation.status === 'HELD') {
        const confirmed = await api.transitionReservation(
          held.reservation.id,
          'confirm',
          held.reservation.version,
          'Confirmed immediately on creation'
        );
        finalReservation = confirmed.reservation;
        txId = confirmed.txId;
      }

      onCreated(finalReservation, txId, held.replayed);
      setGuestName('');
      setGuestEmail('');
      setGuestPhone('');
      setNotes('');
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError('Could not complete reservation transaction.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-reservation-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="new-reservation-title" className="text-lg font-semibold text-[#0F4C5C]">
              New Booking
            </h2>
            <p className="text-xs text-stone-500">
              {restaurant.name} · Locks the table safely so it cannot double-book
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C44]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Table</span>
              <select
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
                required
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
              >
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.label} ({t.minCapacity}–{t.capacity} guests)
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Party Size</span>
              <input
                type="number"
                min={selectedTable?.minCapacity || 1}
                max={selectedTable?.capacity || restaurant.maxPartySize}
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value))}
                required
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Service Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Time Slot</span>
              <select
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                required
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
              >
                {restaurant.openSlots.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Guest Name</span>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Diya Kapoor"
                required
                minLength={2}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Phone</span>
              <input
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="+91 98201 44120"
                required
                minLength={7}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Guest Email</span>
            <input
              type="email"
              value={guestEmail}
              onChange={(e) => setGuestEmail(e.target.value)}
              placeholder="diya.kapoor@example.in"
              required
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5C44] focus:outline-none focus:ring-1 focus:ring-[#0F5C44]"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Booking Source</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as BookingSource)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
              >
                <option value="Phone">Phone Call</option>
                <option value="Walk-In">Walk-In</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Website">Website</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">Notes (optional)</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Dietary preferences or seating notes"
                maxLength={400}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
              />
            </label>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Idempotency Key</span>
              <span className="truncate font-mono text-[11px] text-slate-500">{idempotencyKey}</span>
            </div>
            <div className="mt-2.5 flex flex-col gap-2 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmImmediately}
                  onChange={(e) => setConfirmImmediately(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F5C44] focus:ring-[#0F5C44]"
                />
                <span>Confirm immediately after hold</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateTransientFault}
                  onChange={(e) => setSimulateTransientFault(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F5C44] focus:ring-[#0F5C44]"
                />
                <span>Simulate write conflict retry</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-[#0F5C44] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0B4634] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Committing…' : confirmImmediately ? 'Hold & Confirm' : 'Hold Table'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
