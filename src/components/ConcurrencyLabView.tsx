import { CheckCircle2, Play, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiClientError } from '../services/api';
import type { BurstTestReport, InvariantReport, Restaurant, TableEntity } from '../types/domain';

interface ConcurrencyLabViewProps {
  restaurant: Restaurant | null;
  tables: TableEntity[];
  defaultDate: string;
  onAfterRun: () => Promise<void>;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

export function ConcurrencyLabView({
  restaurant,
  tables,
  defaultDate,
  onAfterRun,
  onNotify,
}: ConcurrencyLabViewProps) {
  const [tableId, setTableId] = useState(tables[0]?.id || '');
  const [date, setDate] = useState(defaultDate);
  const [slotTime, setSlotTime] = useState(restaurant?.openSlots[0] || '21:00');
  const [concurrency, setConcurrency] = useState(12);
  const [scenario, setScenario] = useState<'race-condition' | 'idempotency-replay' | 'transient-retry'>(
    'race-condition'
  );
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<BurstTestReport | null>(null);
  const [invariants, setInvariants] = useState<InvariantReport | null>(null);

  useEffect(() => {
    if (tables.length > 0 && !tables.some((t) => t.id === tableId)) {
      setTableId(tables[0].id);
    }
    if (restaurant && !restaurant.openSlots.includes(slotTime)) {
      setSlotTime(restaurant.openSlots[restaurant.openSlots.length - 1] || '21:00');
    }
  }, [restaurant, tables, tableId, slotTime]);

  const loadInvariants = async () => {
    try {
      const res = await api.getInvariants();
      setInvariants(res);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    loadInvariants();
  }, []);

  if (!restaurant) return null;

  const selectedTable = tables.find((t) => t.id === tableId);

  const handleRun = async () => {
    if (!selectedTable) return;
    setRunning(true);
    try {
      const result = await api.runBurstTest({
        restaurantId: restaurant.id,
        tableId: selectedTable.id,
        date,
        slotTime,
        concurrency,
        scenario,
        partySize: Math.min(2, selectedTable.capacity),
      });
      setReport(result);
      await loadInvariants();
      await onAfterRun();
      onNotify(
        result.summary.invariantPassed ? 'success' : 'error',
        result.summary.invariantNote
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        onNotify('error', `${err.code}: ${err.message}`);
      } else {
        onNotify('error', 'Failed to execute concurrency burst test.');
      }
    } finally {
      setRunning(false);
    }
  };

  const maxDuration = report
    ? Math.max(...report.results.map((r) => r.durationMs), 1)
    : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F4C5C]">Stress Test</h1>
          <p className="text-xs text-stone-500">
            Fire multiple booking requests at the exact same table and time to prove only 1 succeeds and zero double-bookings happen.
          </p>
        </div>
        <button
          type="button"
          onClick={loadInvariants}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C5C]" />
          Re-check Invariants
        </button>
      </div>

      {/* Test Configurator */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Scenario</span>
            <select
              value={scenario}
              onChange={(e) =>
                setScenario(
                  e.target.value as 'race-condition' | 'idempotency-replay' | 'transient-retry'
                )
              }
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="race-condition">Parallel Race Condition</option>
              <option value="idempotency-replay">Idempotency Key Replay</option>
              <option value="transient-retry">Transient WriteConflict Retry</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Target Table</span>
            <select
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Date</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Slot Time</span>
            <select
              value={slotTime}
              onChange={(e) => setSlotTime(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
            >
              {restaurant.openSlots.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">
              Parallel Requests ({concurrency})
            </span>
            <input
              type="range"
              min={2}
              max={40}
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#0F4C5C]"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            {scenario === 'race-condition' &&
              'Sends distinct guests simultaneously competing for one SlotLock. Exactly 1 should return 201 and the rest 409 Conflict.'}
            {scenario === 'idempotency-replay' &&
              'Sends duplicate network retries sharing one Idempotency-Key. Exactly 1 record is inserted and duplicates replay safely.'}
            {scenario === 'transient-retry' &&
              'Injects a MongoDB WriteConflict (112) on the first transaction attempt to verify automatic backoff retry recovery.'}
          </p>
          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-[#0F4C5C] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0A3642] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running Burst…' : `Launch ${concurrency} Parallel Requests`}
          </button>
        </div>
      </div>

      {/* Live Database Invariants */}
      {invariants && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">ACID Database Invariant Checks</h2>
            <span
              className={`text-xs font-medium ${
                invariants.healthy ? 'text-[#0F4C5C]' : 'text-red-700'
              }`}
            >
              {invariants.healthy ? 'All invariants verified' : 'Invariant violation detected'}
            </span>
          </div>
          <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            {invariants.checks.map((chk) => (
              <div key={chk.name} className="px-5 py-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900">
                  {chk.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                  )}
                  <span className="truncate">{chk.name}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{chk.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Burst Results */}
      {report && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">201 Winners</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F4C5C]">
                {report.summary.winners}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">200 Replays</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-blue-700">
                {report.summary.replays}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">409 Conflicts</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
                {report.summary.conflicts}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">500 Errors</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-red-700">
                {report.summary.errors}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">Batch Time</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                {report.totalDurationMs}ms
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-col gap-1 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm font-semibold text-slate-900">
                Per-Request Execution Trace ({report.runId})
              </div>
              <div className="text-xs text-slate-600">{report.summary.invariantNote}</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                    <th className="px-4 py-2.5 text-right">#</th>
                    <th className="px-4 py-2.5">HTTP</th>
                    <th className="px-4 py-2.5">Outcome</th>
                    <th className="px-4 py-2.5 text-right">Attempts</th>
                    <th className="px-4 py-2.5 w-44">Latency</th>
                    <th className="px-4 py-2.5">Tx / Confirmation</th>
                    <th className="px-4 py-2.5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.results.map((r) => {
                    const pct = Math.max(4, Math.round((r.durationMs / maxDuration) * 100));
                    return (
                      <tr key={r.index} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                          {r.index}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-semibold tabular-nums text-slate-900">
                          {r.statusCode}
                        </td>
                        <td
                          className={`px-4 py-2.5 font-medium whitespace-nowrap ${
                            r.outcome === 'CREATED'
                              ? 'text-[#0F4C5C]'
                              : r.outcome === 'IDEMPOTENT_REPLAY'
                                ? 'text-blue-700'
                                : r.outcome === 'CONFLICT_LOCKED'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                          }`}
                        >
                          {r.outcome}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {r.attempts}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full ${
                                  r.outcome === 'CREATED'
                                    ? 'bg-[#0F4C5C]'
                                    : r.outcome === 'IDEMPOTENT_REPLAY'
                                      ? 'bg-blue-600'
                                      : 'bg-amber-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-12 text-right font-mono text-[11px] tabular-nums text-slate-600">
                              {r.durationMs}ms
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {r.confirmationCode ? `${r.confirmationCode} · ${r.txId}` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">{r.message}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
