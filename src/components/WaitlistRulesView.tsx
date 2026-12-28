import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '../services/api';
import type { Restaurant, TableEntity, WaitlistEntry } from '../types/domain';

interface WaitlistRulesViewProps {
  restaurant: Restaurant | null;
  tables: TableEntity[];
  defaultDate: string;
  refreshToken: number;
  onChanged: () => Promise<void>;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

export function WaitlistRulesView({
  restaurant,
  tables,
  defaultDate,
  refreshToken,
  onChanged,
  onNotify,
}: WaitlistRulesViewProps) {
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [preferredSlot, setPreferredSlot] = useState(restaurant?.openSlots[0] || '19:00');
  const [adding, setAdding] = useState(false);

  const [promoteEntry, setPromoteEntry] = useState<WaitlistEntry | null>(null);
  const [promoteTableId, setPromoteTableId] = useState(tables[0]?.id || '');
  const [promoteSlot, setPromoteSlot] = useState(restaurant?.openSlots[0] || '19:00');

  const [holdTtlSeconds, setHoldTtlSeconds] = useState(restaurant?.holdTtlSeconds || 300);
  const [maxPartySize, setMaxPartySize] = useState(restaurant?.maxPartySize || 8);
  const [cancellationWindowMinutes, setCancellationWindowMinutes] = useState(
    restaurant?.cancellationWindowMinutes || 120
  );
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(
    restaurant?.slotDurationMinutes || 90
  );
  const [savingRules, setSavingRules] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!restaurant) return;
    setHoldTtlSeconds(restaurant.holdTtlSeconds);
    setMaxPartySize(restaurant.maxPartySize);
    setCancellationWindowMinutes(restaurant.cancellationWindowMinutes);
    setSlotDurationMinutes(restaurant.slotDurationMinutes);
    setPreferredSlot(restaurant.openSlots[0] || '19:00');
    api
      .getWaitlist(restaurant.id)
      .then((res) => setWaitlist(res.waitlist))
      .catch(() => {});
  }, [restaurant, refreshToken]);

  if (!restaurant) return null;

  const handleAddWaitlist = async (e: FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      await api.createWaitlist({
        restaurantId: restaurant.id,
        guestName,
        guestEmail,
        guestPhone,
        partySize,
        date: defaultDate,
        preferredSlot,
      });
      setGuestName('');
      setGuestEmail('');
      setGuestPhone('');
      onNotify('success', `Added ${guestName} to priority waitlist.`);
      const res = await api.getWaitlist(restaurant.id);
      setWaitlist(res.waitlist);
      await onChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add waitlist entry.');
    } finally {
      setAdding(false);
    }
  };

  const handlePromote = async () => {
    if (!promoteEntry) return;
    try {
      const res = await api.promoteWaitlist(promoteEntry.id, promoteTableId, promoteSlot);
      onNotify(
        'success',
        `Promoted ${promoteEntry.guestName} atomically to ${res.reservation.confirmationCode}.`
      );
      setPromoteEntry(null);
      const wl = await api.getWaitlist(restaurant.id);
      setWaitlist(wl.waitlist);
      await onChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        onNotify('error', `${err.code}: ${err.message}`);
      } else {
        onNotify('error', 'Failed to promote waitlist entry.');
      }
    }
  };

  const handleSaveRules = async (e: FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      const res = await api.updateRules(restaurant.id, {
        holdTtlSeconds,
        maxPartySize,
        cancellationWindowMinutes,
        slotDurationMinutes,
      });
      onNotify('success', `Updated booking rules for ${restaurant.name} · tx ${res.txId}`);
      await onChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save rules.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleSweep = async () => {
    setSweeping(true);
    try {
      const res = await api.sweepHolds();
      onNotify('success', `Swept ${res.expiredCount} expired holds · tx ${res.txId}`);
      await onChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Sweep failed.');
    } finally {
      setSweeping(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      await api.resetDemoState();
      onNotify('success', 'Demo dataset restored cleanly.');
      await onChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#0F4C5C]">Waitlist & Settings</h1>
        <p className="text-xs text-stone-500">
          Move waiting guests into open tables and adjust hold time or party-size limits for your restaurant.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Waitlist Queue */}
        <div className="space-y-5 lg:col-span-2">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Priority Waitlist</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                    <th className="px-4 py-2.5">Guest</th>
                    <th className="px-4 py-2.5 text-right">Party</th>
                    <th className="px-4 py-2.5">Slot</th>
                    <th className="px-4 py-2.5 text-right">Priority</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {waitlist.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No guests on the waitlist for {restaurant.name}.
                      </td>
                    </tr>
                  ) : (
                    waitlist.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{entry.guestName}</div>
                          <div className="text-[11px] text-slate-500">{entry.guestPhone}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {entry.partySize}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                          {entry.preferredSlot}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                          {entry.priorityScore}
                        </td>
                        <td
                          className={`px-4 py-3 font-medium ${
                            entry.status === 'WAITING'
                              ? 'text-amber-700'
                              : entry.status === 'PROMOTED'
                                ? 'text-[#0F4C5C]'
                                : 'text-slate-500'
                          }`}
                        >
                          {entry.status}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {entry.status === 'WAITING' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setPromoteEntry(entry);
                                const fitTable =
                                  tables.find(
                                    (t) =>
                                      entry.partySize >= t.minCapacity &&
                                      entry.partySize <= t.capacity
                                  ) || tables[0];
                                if (fitTable) setPromoteTableId(fitTable.id);
                                setPromoteSlot(entry.preferredSlot);
                              }}
                              className="rounded-md bg-[#0F4C5C] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0B4634] whitespace-nowrap"
                            >
                              Promote
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Closed</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {promoteEntry && (
              <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-slate-700">
                  Promote <strong>{promoteEntry.guestName}</strong> ({promoteEntry.partySize} guests) atomically to:
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={promoteTableId}
                    onChange={(e) => setPromoteTableId(e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} ({t.minCapacity}–{t.capacity})
                      </option>
                    ))}
                  </select>
                  <select
                    value={promoteSlot}
                    onChange={(e) => setPromoteSlot(e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  >
                    {restaurant.openSlots.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handlePromote}
                    className="rounded-md bg-[#0F4C5C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4634]"
                  >
                    Commit Promotion
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromoteEntry(null)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handleAddWaitlist}
            className="rounded-lg border border-slate-200 bg-white p-5"
          >
            <h2 className="text-sm font-semibold text-slate-900">Add Waitlist Guest</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Guest Name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                required
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="email"
                placeholder="guest@example.com"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                required
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="tel"
                placeholder="+91 98450 22310"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                required
                className="rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={1}
                  max={restaurant.maxPartySize}
                  value={partySize}
                  onChange={(e) => setPartySize(Number(e.target.value))}
                  required
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
                <select
                  value={preferredSlot}
                  onChange={(e) => setPreferredSlot(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
                >
                  {restaurant.openSlots.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={adding}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {adding ? 'Saving…' : 'Queue Guest'}
              </button>
            </div>
          </form>
        </div>

        {/* Rules & Maintenance */}
        <div className="space-y-5">
          <form
            onSubmit={handleSaveRules}
            className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
          >
            <h2 className="text-sm font-semibold text-slate-900">Booking Rules</h2>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-slate-700">Hold Lock TTL (seconds)</span>
              <input
                type="number"
                min={30}
                max={1800}
                value={holdTtlSeconds}
                onChange={(e) => setHoldTtlSeconds(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-slate-700">Slot Duration (minutes)</span>
              <input
                type="number"
                min={30}
                max={240}
                value={slotDurationMinutes}
                onChange={(e) => setSlotDurationMinutes(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-slate-700">Max Party Size</span>
              <input
                type="number"
                min={2}
                max={24}
                value={maxPartySize}
                onChange={(e) => setMaxPartySize(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-slate-700">
                Cancellation Window (minutes)
              </span>
              <input
                type="number"
                min={0}
                max={1440}
                value={cancellationWindowMinutes}
                onChange={(e) => setCancellationWindowMinutes(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={savingRules}
              className="w-full rounded-md bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white hover:bg-[#0A3642] disabled:opacity-60"
            >
              {savingRules ? 'Saving…' : 'Save Rules Transactionally'}
            </button>
          </form>

          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Maintenance</h2>
            <p className="text-xs text-slate-500">
              Expired hold locks are automatically swept every 10 seconds, or trigger immediately below.
            </p>
            <button
              type="button"
              disabled={sweeping}
              onClick={handleSweep}
              className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              {sweeping ? 'Sweeping…' : 'Sweep Expired Holds'}
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={handleReset}
              className="w-full rounded-md border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              {resetting ? 'Resetting…' : 'Reset Demo Dataset'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
