import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../services/api';
import type { AuditLog, EngineStatus, OutboxEvent, SlotLock } from '../types/domain';

interface TransactionsAuditViewProps {
  restaurantId: string;
  refreshToken: number;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

export function TransactionsAuditView({
  restaurantId,
  refreshToken,
  onNotify,
}: TransactionsAuditViewProps) {
  const [engine, setEngine] = useState<EngineStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [outboxEvents, setOutboxEvents] = useState<OutboxEvent[]>([]);
  const [slotLocks, setSlotLocks] = useState<SlotLock[]>([]);
  const [tab, setTab] = useState<'audit' | 'outbox' | 'locks'>('audit');
  const [loading, setLoading] = useState(true);
  const [flushing, setFlushing] = useState(false);

  const loadData = async () => {
    if (!restaurantId) return;
    setLoading(true);
    try {
      const res = await api.getAudit(100, undefined, restaurantId);
      setEngine(res.engine);
      setAuditLogs(res.auditLogs);
      setOutboxEvents(res.outboxEvents);
      setSlotLocks(res.slotLocks);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load transaction audit.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, refreshToken]);

  const handleFlush = async () => {
    setFlushing(true);
    try {
      const res = await api.flushOutbox();
      onNotify('success', `Dispatched ${res.publishedCount} pending outbox events.`);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Outbox flush failed.');
    } finally {
      setFlushing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F4C5C]">Activity Log</h1>
          <p className="text-xs text-stone-500">
            Every change made to your restaurant bookings, notification queue, and active table locks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={flushing}
            onClick={handleFlush}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {flushing ? 'Flushing…' : 'Flush Outbox'}
          </button>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Engine Overview */}
      {engine && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-col gap-1 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm font-semibold text-slate-900">{engine.label}</span>
            <span className="text-xs text-slate-500">
              {engine.isolationLevel}
              <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
              {engine.writeConcern}
            </span>
          </div>
          <div className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">Commits</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0F4C5C]">
                {engine.totalCommits}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">Aborts / Conflicts</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-700">
                {engine.totalAborts}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">Tx Retries</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-blue-700">
                {engine.totalRetries}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">Lock Contention</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
                {engine.lockContentionEvents}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-xs text-slate-500">Active SlotLocks</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
                {slotLocks.length}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="flex w-fit items-center gap-1 rounded-lg bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            tab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Audit Log ({auditLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('outbox')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            tab === 'outbox' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Outbox Queue ({outboxEvents.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('locks')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            tab === 'locks' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          SlotLocks ({slotLocks.length})
        </button>
      </div>

      {/* Table Views */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading && auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading transaction ledger…</div>
        ) : tab === 'audit' ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Tx ID</th>
                  <th className="px-4 py-3 text-right">Attempt</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">State Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {log.txId}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      #{log.attempt}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {log.entityType} · {log.entityId}
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{log.actor}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                      {log.afterState ? JSON.stringify(log.afterState) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === 'outbox' ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                  <th className="px-4 py-3">Event Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Tx ID</th>
                  <th className="px-4 py-3 text-right">Attempts</th>
                  <th className="px-4 py-3">Payload</th>
                  <th className="px-4 py-3">Published</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {outboxEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {ev.eventType}
                    </td>
                    <td
                      className={`px-4 py-3 font-medium whitespace-nowrap ${
                        ev.status === 'PUBLISHED'
                          ? 'text-[#0F4C5C]'
                          : ev.status === 'PENDING'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {ev.status}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {ev.txId}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      {ev.attempts}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 max-w-md truncate">
                      {JSON.stringify(ev.payload)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                      {ev.publishedAt ? new Date(ev.publishedAt).toLocaleTimeString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                  <th className="px-4 py-3">Table ID</th>
                  <th className="px-4 py-3">Date & Slot</th>
                  <th className="px-4 py-3">Reservation ID</th>
                  <th className="px-4 py-3">Lock Type</th>
                  <th className="px-4 py-3">Expires</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {slotLocks.map((lock) => (
                  <tr key={lock.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-medium text-slate-900">
                      {lock.tableId}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                      {lock.date} · {lock.slotTime}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                      {lock.reservationId}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {lock.expiresAt ? 'TTL Hold Lock' : 'Permanent Committed Lock'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-500">
                      {lock.expiresAt ? new Date(lock.expiresAt).toLocaleTimeString() : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
