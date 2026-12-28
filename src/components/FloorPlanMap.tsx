import { AnimatePresence, motion } from 'framer-motion';
import { Move, RotateCcw, UtensilsCrossed } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AvailabilityPayload, Reservation, SlotCell, TableEntity } from '../types/domain';

interface TablePos {
  x: number; // percentage 8..92
  y: number; // percentage 8..92
}

interface FloorPlanMapProps {
  availability: AvailabilityPayload;
  selectedSlot: string;
  onSelectSlot: (slotTime: string) => void;
  onOpenNewModal: (tableId: string, slotTime: string) => void;
  onOpenPos?: (tableId: string) => void;
  onTransition: (
    reservation: Reservation,
    action: 'confirm' | 'seat' | 'complete' | 'cancel'
  ) => Promise<void>;
  busyAction: string | null;
}

const ZONE_META: Record<
  TableEntity['zone'],
  { x: number; y: number; w: number; h: number; bg: string; label: string; labelCls: string }
> = {
  Window: {
    x: 2,
    y: 2,
    w: 47,
    h: 46,
    bg: 'bg-sky-50/70 border-sky-200/70',
    label: 'Window',
    labelCls: 'text-sky-700',
  },
  'Main Dining': {
    x: 51,
    y: 2,
    w: 47,
    h: 46,
    bg: 'bg-teal-50/60 border-teal-200/70',
    label: 'Main Dining',
    labelCls: 'text-teal-700',
  },
  Counter: {
    x: 2,
    y: 50,
    w: 47,
    h: 48,
    bg: 'bg-amber-50/65 border-amber-200/70',
    label: 'Counter',
    labelCls: 'text-amber-700',
  },
  Private: {
    x: 51,
    y: 50,
    w: 47,
    h: 48,
    bg: 'bg-indigo-50/60 border-indigo-200/70',
    label: 'Private',
    labelCls: 'text-indigo-700',
  },
};

function defaultPositionsForTables(tables: TableEntity[]): Record<string, TablePos> {
  const byZone: Record<TableEntity['zone'], TableEntity[]> = {
    Window: [],
    'Main Dining': [],
    Counter: [],
    Private: [],
  };
  for (const t of tables) {
    (byZone[t.zone] || byZone['Main Dining']).push(t);
  }

  const out: Record<string, TablePos> = {};
  (Object.keys(byZone) as TableEntity['zone'][]).forEach((zone) => {
    const list = byZone[zone];
    const z = ZONE_META[zone];
    const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(list.length))));
    const rows = Math.max(1, Math.ceil(list.length / cols));
    list.forEach((table, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cellW = z.w / cols;
      const cellH = (z.h - 8) / rows;
      out[table.id] = {
        x: Math.round(z.x + cellW * col + cellW / 2),
        y: Math.round(z.y + 8 + cellH * row + cellH / 2),
      };
    });
  });
  return out;
}

function getSlotVisual(state: SlotCell['state']) {
  switch (state) {
    case 'HELD':
      return {
        box: 'border-amber-500 bg-gradient-to-br from-amber-100 to-orange-100 text-amber-950 shadow-amber-200/70',
        dot: 'bg-amber-500',
        badge: 'Hold',
      };
    case 'CONFIRMED':
      return {
        box: 'border-[#0F4C5C] bg-gradient-to-br from-teal-100 to-cyan-100 text-teal-950 shadow-teal-200/70',
        dot: 'bg-[#0F4C5C]',
        badge: 'Booked',
      };
    case 'SEATED':
      return {
        box: 'border-indigo-600 bg-gradient-to-br from-indigo-100 to-violet-100 text-indigo-950 shadow-indigo-200/70',
        dot: 'bg-indigo-600',
        badge: 'Dining',
      };
    default:
      return {
        box: 'border-emerald-300 bg-white text-stone-800 hover:border-emerald-500 hover:bg-emerald-50/70',
        dot: 'bg-emerald-500',
        badge: 'Free',
      };
  }
}

function formatHoldShort(expiresAt: string | null | undefined, nowMs: number): string | null {
  if (!expiresAt) return null;
  const sec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function seatedMinutes(seatedAt: string | null | undefined, nowMs: number): number {
  if (!seatedAt) return 0;
  return Math.max(0, Math.floor((nowMs - new Date(seatedAt).getTime()) / 60000));
}

export function FloorPlanMap({
  availability,
  selectedSlot,
  onSelectSlot,
  onOpenNewModal,
  onOpenPos,
  onTransition,
  busyAction,
}: FloorPlanMapProps) {
  const { restaurant, slotMatrix, tables } = availability;
  const storageKey = `rb-floor-layout-v1-${restaurant.id}`;
  const mapRef = useRef<HTMLDivElement>(null);

  const defaults = useMemo(() => defaultPositionsForTables(tables), [tables]);
  const [positions, setPositions] = useState<Record<string, TablePos>>(defaults);
  const [arrangeMode, setArrangeMode] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(
    tables[0]?.id || null
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, TablePos>;
        setPositions({ ...defaults, ...parsed });
        return;
      }
    } catch {
      // ignore storage errors
    }
    setPositions(defaults);
  }, [storageKey, defaults]);

  useEffect(() => {
    if (!selectedTableId || !tables.some((t) => t.id === selectedTableId)) {
      setSelectedTableId(tables[0]?.id || null);
    }
  }, [tables, selectedTableId]);

  const savePositions = (next: Record<string, TablePos>) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleResetLayout = () => {
    setPositions(defaults);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingId || !mapRef.current) return;
    const rect = mapRef.current.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / rect.width) * 100;
    const rawY = ((e.clientY - rect.top) / rect.height) * 100;
    const snap = (v: number) => Math.max(9, Math.min(91, Math.round(v / 2) * 2));
    setPositions((prev) => {
      const next = { ...prev, [draggingId]: { x: snap(rawX), y: snap(rawY) } };
      return next;
    });
  };

  const handlePointerUp = () => {
    if (draggingId) {
      savePositions(positions);
      setDraggingId(null);
    }
  };

  const selectedRow = slotMatrix.find((r) => r.table.id === selectedTableId) || null;
  const selectedCell =
    selectedRow?.slots.find((s) => s.slotTime === selectedSlot) || selectedRow?.slots[0] || null;

  return (
    <div className="space-y-4">
      {/* Slot Time Scrubber + Arrange Toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {restaurant.openSlots.map((slot) => {
            const active = slot === selectedSlot;
            let count = 0;
            for (const row of slotMatrix) {
              const s = row.slots.find((x) => x.slotTime === slot);
              if (s && (s.state === 'HELD' || s.state === 'CONFIRMED' || s.state === 'SEATED')) {
                count += 1;
              }
            }
            return (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.94 }}
                key={slot}
                type="button"
                onClick={() => onSelectSlot(slot)}
                className={`relative rounded-md px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-[#0F4C5C] to-[#0D9488] text-white shadow-sm'
                    : 'border border-[#E7DFD1] bg-white text-stone-700 hover:border-teal-300 hover:bg-teal-50/50'
                }`}
              >
                {slot}
                {count > 0 && (
                  <span
                    className={`ml-1.5 text-[10px] ${active ? 'text-amber-200' : 'text-[#C2410C]'}`}
                  >
                    {count}
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setArrangeMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              arrangeMode
                ? 'border-[#C2410C] bg-orange-50 text-[#C2410C]'
                : 'border-[#D6CCBA] bg-white text-stone-700 hover:bg-[#FAF7F2]'
            }`}
          >
            <Move className="h-3.5 w-3.5" />
            {arrangeMode ? 'Done Arranging' : 'Arrange Tables'}
          </button>
          {arrangeMode && (
            <button
              type="button"
              onClick={handleResetLayout}
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-50"
              title="Reset table positions"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Square Floor Map + Side Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Square Interactive Blueprint Canvas */}
        <div className="flex flex-col items-center lg:col-span-7">
          <div
            ref={mapRef}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className={`relative aspect-square w-full max-w-[540px] select-none overflow-hidden rounded-xl border border-[#DFD6C7] bg-[#FCFAF6] shadow-inner ${
              arrangeMode ? 'cursor-crosshair ring-2 ring-[#C2410C]/30' : ''
            }`}
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(15,76,92,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,76,92,0.06) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          >
            {/* 4 Architectural Zone Quadrants */}
            {(Object.keys(ZONE_META) as TableEntity['zone'][]).map((zoneKey) => {
              const z = ZONE_META[zoneKey];
              return (
                <div
                  key={zoneKey}
                  style={{ left: `${z.x}%`, top: `${z.y}%`, width: `${z.w}%`, height: `${z.h}%` }}
                  className={`pointer-events-none absolute rounded-lg border border-dashed p-2 ${z.bg}`}
                >
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${z.labelCls}`}>
                    {z.label}
                  </span>
                </div>
              );
            })}

            {/* Small Square Table Icons */}
            {slotMatrix.map(({ table, slots }) => {
              const cell = slots.find((s) => s.slotTime === selectedSlot) || slots[0];
              const state: SlotCell['state'] = cell?.state || 'AVAILABLE';
              const visual = getSlotVisual(state);
              const pos = positions[table.id] || defaults[table.id] || { x: 50, y: 50 };
              const isSelected = selectedTableId === table.id;
              const isBooked = state !== 'AVAILABLE' && cell?.reservation;
              const holdTime =
                state === 'HELD'
                  ? formatHoldShort(cell?.reservation?.holdExpiresAt || cell?.expiresAt, nowMs)
                  : null;
              const diningMins =
                state === 'SEATED' ? seatedMinutes(cell?.reservation?.seatedAt, nowMs) : 0;
              const turnWarn = state === 'SEATED' && diningMins >= restaurant.slotDurationMinutes - 15;

              const chairsPerSide = table.capacity <= 2 ? 1 : table.capacity <= 4 ? 1 : 2;

              return (
                <div
                  key={table.id}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    isSelected || draggingId === table.id ? 'z-20' : 'z-10'
                  }`}
                >
                  <motion.button
                    type="button"
                    onPointerDown={(e) => {
                      if (arrangeMode) {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDraggingId(table.id);
                      }
                    }}
                    onClick={() => {
                      if (!arrangeMode) {
                        setSelectedTableId(table.id);
                      }
                    }}
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{
                      scale: draggingId === table.id ? 1.12 : isSelected ? 1.07 : 1,
                      opacity: 1,
                    }}
                    whileHover={{ scale: arrangeMode ? 1.08 : 1.09 }}
                    whileTap={{ scale: 0.94 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                    className={`group relative flex h-[62px] w-[62px] flex-col items-center justify-center rounded-lg border-2 shadow-sm focus-visible:outline-none ${visual.box} ${
                      isSelected ? 'ring-2 ring-[#C2410C] ring-offset-2' : ''
                    } ${arrangeMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                    title={`${table.code} · ${table.label} (${table.capacity} seats)`}
                  >
                    {/* Mini Chair Indicators (Top / Bottom) */}
                    <div className="pointer-events-none absolute -top-1.5 flex gap-1.5">
                      {Array.from({ length: chairsPerSide }).map((_, i) => (
                        <span key={i} className="h-1 w-3 rounded-full bg-stone-400/75" />
                      ))}
                    </div>
                    <div className="pointer-events-none absolute -bottom-1.5 flex gap-1.5">
                      {Array.from({ length: chairsPerSide }).map((_, i) => (
                        <span key={i} className="h-1 w-3 rounded-full bg-stone-400/75" />
                      ))}
                    </div>
                    {/* Extra side chairs for 4+ seaters */}
                    {table.capacity >= 4 && (
                      <>
                        <span className="pointer-events-none absolute -left-1.5 h-3 w-1 rounded-full bg-stone-400/75" />
                        <span className="pointer-events-none absolute -right-1.5 h-3 w-1 rounded-full bg-stone-400/75" />
                      </>
                    )}

                    {/* Pulse ring for active Holds or Seated diners */}
                    {(state === 'HELD' || state === 'SEATED') && (
                      <motion.span
                        aria-hidden="true"
                        animate={{ scale: [1, 1.24, 1], opacity: [0.55, 0, 0.55] }}
                        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                        className={`pointer-events-none absolute inset-0 rounded-lg border-2 ${
                          state === 'HELD' ? 'border-amber-400' : 'border-indigo-500'
                        }`}
                      />
                    )}

                    <span className="font-mono text-xs font-bold leading-none">{table.code}</span>
                    <span className="mt-1 font-mono text-[9px] font-semibold uppercase tracking-wide opacity-80 tabular-nums">
                      {holdTime
                        ? holdTime
                        : state === 'SEATED'
                          ? `${diningMins}m`
                          : isBooked
                            ? `${cell.reservation!.partySize}p`
                            : `${table.capacity}s`}
                    </span>
                    <span
                      className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                        turnWarn ? 'bg-rose-500' : visual.dot
                      }`}
                    />
                  </motion.button>
                </div>
              );
            })}

            {/* Subtle Entrance Marker */}
            <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-white/90 px-2.5 py-0.5 text-[9px] font-semibold uppercase tracking-widest text-stone-500 shadow-sm ring-1 ring-stone-200">
              Entrance
            </div>
          </div>

          {/* Compact Legend */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm border border-emerald-400 bg-white" />
              Free
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm border border-amber-500 bg-amber-100" />
              Hold (timer)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm border border-[#0F4C5C] bg-teal-100" />
              Booked
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm border border-indigo-600 bg-indigo-100" />
              Dining
            </span>
          </div>
        </div>

        {/* Live Selected Table Inspector */}
        <div className="flex flex-col justify-between lg:col-span-5">
          <AnimatePresence mode="wait">
            {selectedRow ? (
              <motion.div
                key={`${selectedRow.table.id}-${selectedSlot}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="flex h-full flex-col justify-between rounded-xl border border-[#E7DFD1] bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-stone-500">
                        {selectedRow.table.zone} · {selectedSlot}
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-[#0F4C5C]">
                        Table {selectedRow.table.code} — {selectedRow.table.label}
                      </h3>
                    </div>
                    <span
                      className={`rounded-md px-2 py-1 font-mono text-[10px] font-semibold uppercase ${
                        selectedCell?.state === 'SEATED'
                          ? 'bg-indigo-100 text-indigo-800'
                          : selectedCell?.state === 'CONFIRMED'
                            ? 'bg-teal-100 text-[#0F4C5C]'
                            : selectedCell?.state === 'HELD'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {getSlotVisual(selectedCell?.state || 'AVAILABLE').badge}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    Seats {selectedRow.table.minCapacity}–{selectedRow.table.capacity} guests
                  </p>

                  {selectedCell?.reservation ? (
                    <div className="mt-5 space-y-3 rounded-lg border border-[#EFE9DD] bg-[#FAF7F2] p-4 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#0F4C5C]">
                          {selectedCell.reservation.confirmationCode}
                        </span>
                        <span className="font-medium text-stone-600">
                          {selectedCell.reservation.source}
                        </span>
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-stone-900">
                          {selectedCell.reservation.guestName}
                        </p>
                        <p className="mt-0.5 text-stone-600 tabular-nums">
                          {selectedCell.reservation.partySize} guests ·{' '}
                          {selectedCell.reservation.guestPhone}
                        </p>
                      </div>
                      {selectedCell.reservation.notes && (
                        <p className="italic text-amber-900">
                          Note: {selectedCell.reservation.notes}
                        </p>
                      )}
                      {selectedCell.state === 'SEATED' && (
                        <div className="border-t border-[#E7DFD1] pt-2.5 text-[11px] font-medium text-indigo-800 tabular-nums">
                          Dining time: {seatedMinutes(selectedCell.reservation.seatedAt, nowMs)} min /{' '}
                          {restaurant.slotDurationMinutes} min turn
                        </div>
                      )}
                      {selectedCell.state === 'HELD' && (
                        <div className="border-t border-[#E7DFD1] pt-2.5 text-[11px] font-medium text-amber-900 tabular-nums">
                          Hold expires in{' '}
                          {formatHoldShort(
                            selectedCell.reservation.holdExpiresAt || selectedCell.expiresAt,
                            nowMs
                          ) || '0:00'}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-5 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/40 p-5 text-center text-xs text-stone-600">
                      This table is free at <span className="font-mono font-semibold">{selectedSlot}</span>.
                      Seat a walk-in or add a reservation below.
                    </div>
                  )}
                </div>

                <div className="mt-6 flex flex-wrap gap-2">
                  {!selectedCell?.reservation ? (
                    <button
                      type="button"
                      onClick={() => onOpenNewModal(selectedRow.table.id, selectedSlot)}
                      className="flex-1 rounded-md bg-gradient-to-r from-[#EA580C] to-[#C2410C] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-95"
                    >
                      Book Table {selectedRow.table.code}
                    </button>
                  ) : (
                    <>
                      {selectedCell.reservation.status === 'HELD' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => onTransition(selectedCell.reservation!, 'confirm')}
                          className="flex-1 rounded-md bg-[#0F4C5C] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#0A3642] disabled:opacity-60"
                        >
                          Confirm Booking
                        </button>
                      )}
                      {selectedCell.reservation.status === 'CONFIRMED' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => onTransition(selectedCell.reservation!, 'seat')}
                          className="flex-1 rounded-md bg-indigo-700 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
                        >
                          Seat Guests
                        </button>
                      )}
                      {selectedCell.reservation.status === 'SEATED' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => onTransition(selectedCell.reservation!, 'complete')}
                          className="flex-1 rounded-md bg-stone-900 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
                        >
                          Mark Finished
                        </button>
                      )}
                      {(selectedCell.reservation.status === 'HELD' ||
                        selectedCell.reservation.status === 'CONFIRMED') && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => onTransition(selectedCell.reservation!, 'cancel')}
                          className="rounded-md border border-rose-200 bg-white px-3.5 py-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      )}
                    </>
                  )}
                  {onOpenPos && (
                    <button
                      type="button"
                      onClick={() => onOpenPos(selectedRow.table.id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-semibold text-[#0F4C5C] hover:bg-teal-100"
                    >
                      <UtensilsCrossed className="h-3.5 w-3.5" />
                      Open POS
                    </button>
                  )}
                </div>
              </motion.div>
            ) : (
              <div className="rounded-xl border border-[#E7DFD1] bg-white p-8 text-center text-xs text-stone-500">
                Click any table on the square floor map to view live details and actions.
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
