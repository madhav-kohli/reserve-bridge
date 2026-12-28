import { Calendar, CheckCircle2, Clock, MapPin, Minus, Plus, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '../services/api';
import type { PublicRestaurantInfo, PublicSlotAvailability } from '../types/domain';

interface PublicBookingPageProps {
  slug: string;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function PublicBookingPage({ slug }: PublicBookingPageProps) {
  const [date, setDate] = useState(getTodayIso);
  const [partySize, setPartySize] = useState(2);
  const [restaurant, setRestaurant] = useState<PublicRestaurantInfo | null>(null);
  const [slots, setSlots] = useState<PublicSlotAvailability[]>([]);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    confirmationCode: string;
    restaurantName: string;
    date: string;
    slotTime: string;
    partySize: number;
    guestName: string;
    tableCode: string;
    tableZone: string;
  } | null>(null);

  const loadAvailability = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getPublicRestaurant(slug, date, partySize);
      setRestaurant(res.restaurant);
      setSlots(res.slots);
      setSelectedSlot((prev) => {
        if (res.slots.some((s) => s.slotTime === prev && s.available)) return prev;
        return res.slots.find((s) => s.available)?.slotTime || '';
      });
    } catch (err) {
      setLoadError(
        err instanceof ApiClientError ? err.message : 'This booking link is not available.'
      );
    } finally {
      setLoading(false);
    }
  }, [slug, date, partySize]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  const handleBook = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      setSubmitError('Please pick an open time slot.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const idemKey = `pub-${slug.slice(0, 12)}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const res = await api.createPublicBooking(
        slug,
        {
          date,
          slotTime: selectedSlot,
          partySize,
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
          guestEmail: guestEmail.trim() || undefined,
          notes: notes.trim(),
        },
        idemKey
      );
      setConfirmation(res);
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not confirm your table. Please try another slot.'
      );
      await loadAvailability();
    } finally {
      setSubmitting(false);
    }
  };

  if (loadError && !restaurant) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4">
        <div className="max-w-sm rounded-xl border border-[#E7DFD1] bg-white p-8 text-center">
          <h1 className="text-lg font-semibold text-[#0F4C5C]">Booking Page Unavailable</h1>
          <p className="mt-2 text-sm text-stone-600">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-xl overflow-hidden rounded-2xl border border-[#E7DFD1] bg-white">
        {/* Restaurant Hero */}
        <div className="relative h-48 bg-[#0E2C34]">
          {restaurant?.imageUrl && (
            <img
              src={restaurant.imageUrl}
              alt={restaurant.name}
              className="h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#081F25]/90 via-[#081F25]/45 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-6 text-white">
            <p className="text-xs font-medium text-amber-200">{restaurant?.cuisine || 'Dining'}</p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight">
              {restaurant?.name || 'Loading…'}
            </h1>
            {restaurant && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-teal-100/90">
                <MapPin className="h-3.5 w-3.5" />
                {restaurant.neighborhood}, {restaurant.city}
              </p>
            )}
          </div>
        </div>

        <div className="p-6">
          {confirmation ? (
            <div className="text-center py-4">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#0F4C5C]" />
              <h2 className="mt-3 text-xl font-semibold text-[#0F4C5C]">Table Confirmed!</h2>
              <p className="mt-1 text-sm text-stone-600">
                We have saved your seat at {confirmation.restaurantName}.
              </p>

              <div className="mt-6 rounded-xl border border-[#E7DFD1] bg-[#FAF7F2] p-5 text-left">
                <div className="flex items-center justify-between border-b border-[#E7DFD1] pb-3">
                  <span className="text-xs font-medium text-stone-500">Booking Code</span>
                  <span className="font-mono text-lg font-bold text-[#C2410C]">
                    {confirmation.confirmationCode}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-stone-500">Guest</p>
                    <p className="mt-0.5 font-semibold text-stone-900">{confirmation.guestName}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Guests</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-stone-900">
                      {confirmation.partySize} people
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-500">Date &amp; Time</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-stone-900">
                      {confirmation.date} · {confirmation.slotTime}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-500">Assigned Table</p>
                    <p className="mt-0.5 font-semibold text-stone-900">
                      {confirmation.tableCode} ({confirmation.tableZone})
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setConfirmation(null);
                  setNotes('');
                  loadAvailability();
                }}
                className="mt-6 rounded-md border border-[#D6CCBA] bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-[#FAF7F2]"
              >
                Make Another Booking
              </button>
            </div>
          ) : (
            <form onSubmit={handleBook} className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="mb-1.5 flex items-center gap-1.5 font-medium text-stone-700">
                    <Calendar className="h-3.5 w-3.5 text-[#0F4C5C]" />
                    Date
                  </span>
                  <input
                    type="date"
                    min={getTodayIso()}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2.5 text-sm font-medium text-stone-900"
                  />
                </label>

                <div className="text-xs">
                  <span className="mb-1.5 flex items-center gap-1.5 font-medium text-stone-700">
                    <Users className="h-3.5 w-3.5 text-[#0F4C5C]" />
                    Guests
                  </span>
                  <div className="flex h-[42px] items-center justify-between rounded-md border border-stone-300 bg-white px-2">
                    <button
                      type="button"
                      onClick={() => setPartySize((p) => Math.max(1, p - 1))}
                      className="rounded p-1.5 text-stone-600 hover:bg-stone-100"
                      aria-label="Decrease guests"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="font-mono text-sm font-semibold tabular-nums text-stone-900">
                      {partySize} {partySize === 1 ? 'guest' : 'guests'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPartySize((p) => Math.min(restaurant?.maxPartySize || 8, p + 1))
                      }
                      className="rounded p-1.5 text-stone-600 hover:bg-stone-100"
                      aria-label="Increase guests"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <span className="mb-2 flex items-center gap-1.5 text-xs font-medium text-stone-700">
                  <Clock className="h-3.5 w-3.5 text-[#0F4C5C]" />
                  Pick an open time
                </span>
                {loading ? (
                  <p className="py-3 text-xs text-stone-500">Checking live tables…</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {slots.map((s) => {
                      const active = selectedSlot === s.slotTime;
                      return (
                        <button
                          key={s.slotTime}
                          type="button"
                          disabled={!s.available}
                          onClick={() => setSelectedSlot(s.slotTime)}
                          className={`rounded-md border px-2 py-2.5 text-center font-mono text-xs font-medium transition-colors ${
                            !s.available
                              ? 'cursor-not-allowed border-stone-200 bg-stone-50 text-stone-400 line-through'
                              : active
                                ? 'border-[#C2410C] bg-[#C2410C] text-white'
                                : 'border-[#D6CCBA] bg-white text-stone-800 hover:border-[#0F4C5C]'
                          }`}
                        >
                          {s.slotTime}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-[#EFE9DD] pt-4 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="mb-1 block font-medium text-stone-700">Your Name</span>
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Priya Sharma"
                    required
                    minLength={2}
                    className="w-full rounded-md border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
                  />
                </label>

                <label className="block text-xs">
                  <span className="mb-1 block font-medium text-stone-700">Phone Number</span>
                  <input
                    type="tel"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="+91 98201 44512"
                    required
                    minLength={7}
                    className="w-full rounded-md border border-stone-300 px-3 py-2.5 text-sm text-stone-900 tabular-nums focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
                  />
                </label>
              </div>

              <label className="block text-xs">
                <span className="mb-1 block font-medium text-stone-700">
                  Email <span className="font-normal text-stone-400">(optional)</span>
                </span>
                <input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="priya@example.in"
                  className="w-full rounded-md border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
                />
              </label>

              <label className="block text-xs">
                <span className="mb-1 block font-medium text-stone-700">
                  Special Request <span className="font-normal text-stone-400">(optional)</span>
                </span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Window seat, birthday, Jain food, high chair…"
                  className="w-full rounded-md border border-stone-300 px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
                />
              </label>

              {submitError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !selectedSlot}
                className="w-full rounded-md bg-[#C2410C] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] disabled:opacity-60"
              >
                {submitting
                  ? 'Confirming your table…'
                  : selectedSlot
                    ? `Reserve Table for ${partySize} at ${selectedSlot}`
                    : 'No open slots for this selection'}
              </button>

              <p className="text-center text-[11px] text-stone-400">
                No login required · Instant confirmation powered by ReserveBridge
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
