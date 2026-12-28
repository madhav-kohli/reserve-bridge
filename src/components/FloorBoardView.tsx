import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiClientError } from '../services/api';
import type { AvailabilityPayload, Reservation, SlotCell } from '../types/domain';
import { FloorPlanMap } from './FloorPlanMap';

interface FloorBoardViewProps {
  availability: AvailabilityPayload | null;
  loading: boolean;
  date: string;
  onDateChange: (date: string) => void;
  onOpenNewModal: (tableId: string, slotTime: string) => void;
  onOpenPos?: (tableId: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'error', message: string) => void;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

const STATE_STYLES: Record<SlotCell['state'], string> = {
  AVAILABLE: 'text-stone-500 hover:bg-teal-50 hover:text-[#0F4C5C]',
  HELD: 'bg-amber-100/95 text-amber-950 ring-1 ring-amber-300/80 hover:bg-amber-200/85',
  CONFIRMED: 'bg-teal-100/90 text-teal-950 ring-1 ring-teal-300/70 hover:bg-teal-200/80',
  SEATED: 'bg-indigo-100/95 text-indigo-950 ring-1 ring-indigo-300/80 hover:bg-indigo-200/85',
  COMPLETED: 'bg-stone-100 text-stone-600',
  CANCELLED: 'text-rose-400',
  EXPIRED: 'text-stone-400',
};

function useAnimatedNumber(target: number, durationMs = 650): number {
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);

  useEffect(() => {
    const startVal = prevRef.current;
    const delta = target - startVal;
    if (delta === 0) {
      setDisplay(target);
      return;
    }

    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + delta * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [target, durationMs]);

  return display;
}

function formatHoldCountdown(expiresAt: string | null | undefined, nowMs: number): string | null {
  if (!expiresAt) return null;
  const remSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  const m = Math.floor(remSec / 60);
  const s = remSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function FloorBoardView({
  availability,
  loading,
  date,
  onDateChange,
  onOpenNewModal,
  onOpenPos,
  onRefresh,
  onNotify,
  isAuthenticated,
  onRequireAuth,
}: FloorBoardViewProps) {
  const [selectedCell, setSelectedCell] = useState<{
    tableCode: string;
    tableLabel: string;
    reservation: Reservation;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [viewMode, setViewMode] = useState<'map' | 'grid'>('map');
  const [selectedSlot, setSelectedSlot] = useState<string>('19:00');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const slots = availability?.restaurant.openSlots;
    if (slots && slots.length > 0 && !slots.includes(selectedSlot)) {
      setSelectedSlot(slots.includes('19:00') ? '19:00' : slots[0]);
    }
  }, [availability?.restaurant.openSlots, selectedSlot]);

  const slotMatrix = availability?.slotMatrix || [];
  let openCount = 0;
  let heldCount = 0;
  let confirmedCount = 0;
  let seatedCount = 0;
  for (const row of slotMatrix) {
    for (const slot of row.slots) {
      if (slot.state === 'AVAILABLE') openCount += 1;
      else if (slot.state === 'HELD') heldCount += 1;
      else if (slot.state === 'CONFIRMED') confirmedCount += 1;
      else if (slot.state === 'SEATED') seatedCount += 1;
    }
  }

  const totalSlots = Math.max(1, openCount + heldCount + confirmedCount + seatedCount);
  const bookedPct = Math.round(((heldCount + confirmedCount + seatedCount) / totalSlots) * 100);

  const hourlyData = (availability?.restaurant.openSlots || []).map((slotTime) => {
    let booked = 0;
    let open = 0;
    for (const row of slotMatrix) {
      const cell = row.slots.find((s) => s.slotTime === slotTime);
      if (!cell || cell.state === 'AVAILABLE') open += 1;
      else if (cell.state === 'HELD' || cell.state === 'CONFIRMED' || cell.state === 'SEATED') {
        booked += 1;
      }
    }
    return { slot: slotTime, Booked: booked, Open: open };
  });

  const slotMixData = [
    { name: 'Open', value: openCount, color: '#0D9488' },
    { name: 'Hold', value: heldCount, color: '#F59E0B' },
    { name: 'Confirmed', value: confirmedCount, color: '#0F4C5C' },
    { name: 'Seated', value: seatedCount, color: '#4F46E5' },
  ].filter((d) => d.value > 0);

  const animOpen = useAnimatedNumber(openCount);
  const animHeld = useAnimatedNumber(heldCount);
  const animConfirmed = useAnimatedNumber(confirmedCount);
  const animSeated = useAnimatedNumber(seatedCount);
  const animBookedPct = useAnimatedNumber(bookedPct);

  if (loading && !availability) {
    return (
      <div className="space-y-6">
        <div className="h-48 animate-pulse rounded-lg border border-[#E7DFD1] bg-[#EFE9DD]" />
        <div className="h-72 animate-pulse rounded-lg border border-[#E7DFD1] bg-[#EFE9DD]" />
      </div>
    );
  }

  if (!availability) {
    return (
      <div className="rounded-lg border border-[#E7DFD1] bg-white p-10 text-center text-sm text-stone-500">
        Select a restaurant to view real-time table slot availability.
      </div>
    );
  }

  const { restaurant } = availability;

  const runTransition = async (
    reservation: Reservation,
    action: 'confirm' | 'seat' | 'complete' | 'cancel'
  ) => {
    if (!isAuthenticated) {
      onRequireAuth();
      onNotify('error', 'Sign in first to obtain a Bearer JWT for reservation updates.');
      return;
    }
    setBusyAction(action);
    try {
      const res = await api.transitionReservation(
        reservation.id,
        action,
        reservation.version,
        `Quick action from Floor Board`
      );
      onNotify(
        'success',
        `${res.reservation.confirmationCode} moved to ${res.reservation.status} (v${res.reservation.version}) · tx ${res.txId}`
      );
      setSelectedCell(null);
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        onNotify('error', `${err.code}: ${err.message}`);
      } else {
        onNotify('error', 'Failed to update reservation status.');
      }
      await onRefresh();
    } finally {
      setBusyAction(null);
    }
  };

  const kpiCards = [
    {
      label: 'Open Slots',
      value: animOpen,
      raw: openCount,
      tone: 'bg-white',
      labelCls: 'text-stone-500',
      numCls: 'text-stone-900',
      barCls: 'bg-stone-300',
    },
    {
      label: 'Active Holds',
      value: animHeld,
      raw: heldCount,
      tone: 'bg-amber-50/50',
      labelCls: 'text-amber-900/80',
      numCls: 'text-[#C2410C]',
      barCls: 'bg-[#C2410C]',
    },
    {
      label: 'Confirmed',
      value: animConfirmed,
      raw: confirmedCount,
      tone: 'bg-teal-50/55',
      labelCls: 'text-teal-900/80',
      numCls: 'text-[#0F4C5C]',
      barCls: 'bg-[#0F4C5C]',
    },
    {
      label: 'Seated',
      value: animSeated,
      raw: seatedCount,
      tone: 'bg-indigo-50/55',
      labelCls: 'text-indigo-900/80',
      numCls: 'text-indigo-800',
      barCls: 'bg-indigo-600',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Restaurant Hero Banner with visible Ken Burns motion, light shimmer, and live occupancy bar */}
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-xl border border-[#E7DFD1] bg-[#0E2C34]"
      >
        {!imgFailed ? (
          <motion.img
            src={restaurant.imageUrl}
            alt={`${restaurant.name} dining room in ${restaurant.city}`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            initial={{ scale: 1.02 }}
            animate={{ scale: [1.02, 1.11, 1.02], x: [0, -14, 0], y: [0, -6, 0] }}
            transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
            className="h-48 w-full object-cover object-center sm:h-52"
          />
        ) : (
          <div className="h-48 w-full bg-gradient-to-br from-[#0E2C34] via-[#0F4C5C] to-[#9A3412] sm:h-52" />
        )}

        {/* Warm moving sunlight sheen */}
        <motion.div
          aria-hidden="true"
          initial={{ x: '-140%', opacity: 0 }}
          animate={{ x: '260%', opacity: [0, 0.32, 0] }}
          transition={{ duration: 5.5, repeat: Infinity, repeatDelay: 2.5, ease: 'easeInOut' }}
          className="pointer-events-none absolute inset-y-0 w-1/3 skew-x-[-18deg] bg-gradient-to-r from-transparent via-amber-100/40 to-transparent"
        />

        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/15" />

        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-6 sm:flex-row sm:items-end sm:justify-between">
          <motion.div
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, delay: 0.12 }}
          >
            <p className="text-xs text-amber-200">
              {restaurant.cuisine}
              <span className="mx-2 text-amber-200/60" aria-hidden="true">
                ·
              </span>
              {restaurant.neighborhood}, {restaurant.city}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
              {restaurant.name}
            </h1>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, delay: 0.2 }}
            className="flex flex-col gap-2 sm:items-end"
          >
            <div className="flex items-center gap-4 text-xs text-stone-100 tabular-nums">
              <span>Turn: {restaurant.slotDurationMinutes}m</span>
              <span aria-hidden="true" className="text-stone-400">
                ·
              </span>
              <span>Hold TTL: {restaurant.holdTtlSeconds}s</span>
              <span aria-hidden="true" className="text-stone-400">
                ·
              </span>
              <span>Max party: {restaurant.maxPartySize}</span>
            </div>
            {/* Live Occupancy Bar */}
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-medium text-amber-200 tabular-nums">
                Occupancy {animBookedPct}%
              </span>
              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white/20">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, Math.max(4, bookedPct))}%` }}
                  transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1], delay: 0.25 }}
                  className="h-full rounded-full bg-gradient-to-r from-amber-300 via-orange-400 to-[#C2410C]"
                />
              </div>
            </div>
          </motion.div>
        </div>
      </motion.div>

      {/* Animated KPI Strip with live bottom fill bars */}
      <div className="grid grid-cols-2 divide-y divide-[#E7DFD1] overflow-hidden rounded-xl border border-[#E7DFD1] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {kpiCards.map((card, i) => (
          <motion.div
            key={card.label}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08 * i, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ y: -3, transition: { duration: 0.18 } }}
            className={`relative px-5 py-4 transition-colors ${card.tone}`}
          >
            <p className={`text-xs ${card.labelCls}`}>{card.label}</p>
            <motion.p
              key={`${card.label}-${card.raw}`}
              initial={{ scale: 0.92 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 20 }}
              className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${card.numCls}`}
            >
              {card.value}
            </motion.p>
            <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-stone-200/70">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: Math.min(1, Math.max(card.raw > 0 ? 0.08 : 0, card.raw / totalSlots)) }}
                transition={{ duration: 0.8, delay: 0.15 + 0.08 * i, ease: [0.16, 1, 0.3, 1] }}
                style={{ originX: 0 }}
                className={`h-full rounded-full ${card.barCls}`}
              />
            </div>
          </motion.div>
        ))}
      </div>

      {/* Live Colorful Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-[#E7DFD1] bg-white p-5 shadow-sm lg:col-span-8"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Service Rush by Time Slot</h2>
              <p className="text-[11px] text-stone-500">
                Booked vs. open tables across tonight&apos;s seating curve
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#C2410C]" />
                Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
                Open
              </span>
            </div>
          </div>

          <div className="mt-3 h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hourlyData} margin={{ top: 8, right: 10, left: -22, bottom: 0 }}>
                <defs>
                  <linearGradient id="rbBookedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C2410C" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="rbOpenGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0D9488" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0F4C5C" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE9DD" vertical={false} />
                <XAxis
                  dataKey="slot"
                  tick={{ fontSize: 11, fill: '#57534E' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#78716C' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E7DFD1',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="Open"
                  stroke="#0D9488"
                  strokeWidth={2.2}
                  fill="url(#rbOpenGrad)"
                  isAnimationActive={true}
                  animationDuration={900}
                />
                <Area
                  type="monotone"
                  dataKey="Booked"
                  stroke="#C2410C"
                  strokeWidth={2.5}
                  fill="url(#rbBookedGrad)"
                  isAnimationActive={true}
                  animationDuration={1000}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col justify-between rounded-xl border border-[#E7DFD1] bg-white p-5 shadow-sm lg:col-span-4"
        >
          <div>
            <h2 className="text-sm font-semibold text-stone-900">Live Slot Mix</h2>
            <p className="text-[11px] text-stone-500">Current distribution for {date}</p>
          </div>

          <div className="relative my-2 h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slotMixData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={44}
                  outerRadius={64}
                  paddingAngle={4}
                  cornerRadius={5}
                  isAnimationActive={true}
                  animationDuration={850}
                >
                  {slotMixData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E7DFD1',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-lg font-bold tabular-nums text-[#0F4C5C]">
                {animBookedPct}%
              </span>
              <span className="text-[10px] text-stone-500">booked</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-stone-600">
            {slotMixData.map((d) => (
              <span key={d.name} className="inline-flex items-center gap-1 tabular-nums">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: d.color }} />
                {d.name}: {d.value}
              </span>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Interactive Floor Map / Time Grid Switcher */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.48, delay: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-xl border border-[#E7DFD1] bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-[#E7DFD1] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#0F4C5C]">Tables</h2>
            <p className="text-xs text-stone-500">
              {viewMode === 'map'
                ? 'Tap a square table to book, seat, or open POS — or click Arrange Tables to drag your layout.'
                : 'Click an open time to add a booking, or click a booked slot to confirm, seat, or cancel.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-[#F4EFE6] p-1">
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'map'
                    ? 'bg-white text-[#0F4C5C] shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Floor Map
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'grid'
                    ? 'bg-white text-[#0F4C5C] shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Time Grid
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-stone-600">
              <span className="whitespace-nowrap">Service Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => onDateChange(e.target.value)}
                className="rounded-md border border-[#D6CCBA] bg-[#FAF7F2] px-3 py-1.5 text-sm tabular-nums text-stone-900 transition-colors focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
              />
            </label>
          </div>
        </div>

        {viewMode === 'map' ? (
          <div className="p-5">
            <FloorPlanMap
              availability={availability}
              selectedSlot={selectedSlot}
              onSelectSlot={setSelectedSlot}
              onOpenNewModal={onOpenNewModal}
              onOpenPos={onOpenPos}
              onTransition={runTransition}
              busyAction={busyAction}
            />
          </div>
        ) : (
        <>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E7DFD1] bg-[#F5F0E6] text-xs font-medium text-stone-700">
                <th className="sticky left-0 z-10 min-w-[185px] border-r border-[#E7DFD1] bg-[#F5F0E6] px-4 py-3">
                  Table &amp; Seating Zone
                </th>
                {restaurant.openSlots.map((slot) => (
                  <th
                    key={slot}
                    className="min-w-[104px] px-2 py-3 text-center font-mono tabular-nums"
                  >
                    {slot}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE9DD] text-xs">
              {slotMatrix.map(({ table, slots }, rowIdx) => (
                <motion.tr
                  key={`${date}-${table.id}`}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.35,
                    delay: 0.045 * rowIdx,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="transition-colors duration-150 hover:bg-[#FAF7F2]"
                >
                  <td className="sticky left-0 z-10 border-r border-[#E7DFD1] bg-white px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#0F4C5C]">{table.code}</span>
                      <span className="font-mono text-[11px] tabular-nums text-stone-400">
                        v{table.version}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-stone-500">
                      {table.label}
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      {table.minCapacity}–{table.capacity}
                    </p>
                  </td>
                  {slots.map((slot) => {
                    const isBooked = slot.state !== 'AVAILABLE' && slot.reservation;
                    const isSelected =
                      isBooked && selectedCell?.reservation.id === slot.reservation?.id;
                    const holdCountdown =
                      slot.state === 'HELD'
                        ? formatHoldCountdown(slot.reservation?.holdExpiresAt || slot.expiresAt, nowMs)
                        : null;

                    return (
                      <td key={slot.slotTime} className="p-1.5 align-middle">
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.06, y: -1 }}
                          whileTap={{ scale: 0.94 }}
                          animate={
                            slot.state === 'HELD'
                              ? { scale: [1, 1.025, 1] }
                              : slot.state === 'SEATED'
                                ? { boxShadow: ['0 0 0 0 rgba(79,70,229,0)', '0 0 0 4px rgba(79,70,229,0.16)', '0 0 0 0 rgba(79,70,229,0)'] }
                                : undefined
                          }
                          transition={
                            slot.state === 'HELD' || slot.state === 'SEATED'
                              ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
                              : { type: 'spring', stiffness: 420, damping: 24 }
                          }
                          onClick={() => {
                            if (isBooked && slot.reservation) {
                              setSelectedCell({
                                tableCode: table.code,
                                tableLabel: table.label,
                                reservation: slot.reservation,
                              });
                            } else {
                              onOpenNewModal(table.id, slot.slotTime);
                            }
                          }}
                          className={`relative flex min-h-[46px] w-full flex-col items-center justify-center overflow-hidden rounded-md px-2 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] ${STATE_STYLES[slot.state]} ${
                            isSelected ? 'ring-2 ring-[#0F4C5C] shadow-md' : ''
                          }`}
                        >
                          {isBooked && slot.reservation ? (
                            <>
                              <span className="max-w-[96px] truncate font-medium">
                                {slot.reservation.guestName.split(' ')[0]} ({slot.reservation.partySize})
                              </span>
                              <span className="mt-0.5 font-mono text-[10px] uppercase tracking-wide opacity-85 tabular-nums">
                                {holdCountdown ? `HOLD ${holdCountdown}` : slot.state}
                              </span>
                            </>
                          ) : (
                            <span className="text-[11px] font-medium">Open</span>
                          )}
                        </motion.button>
                      </td>
                    );
                  })}
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>

        <AnimatePresence>
          {selectedCell && (
            <motion.div
              key={selectedCell.reservation.id}
              initial={{ opacity: 0, height: 0, y: 10 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0, y: 8 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden border-t border-[#E7DFD1] bg-[#FAF7F2]"
            >
              <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-stone-700">
                  <div className="flex flex-wrap items-center gap-2 font-medium text-stone-900">
                    <span className="font-mono text-[#0F4C5C]">
                      {selectedCell.reservation.confirmationCode}
                    </span>
                    <span aria-hidden="true" className="text-stone-400">
                      ·
                    </span>
                    <span>{selectedCell.reservation.guestName}</span>
                    <span aria-hidden="true" className="text-stone-400">
                      ·
                    </span>
                    <span>{selectedCell.tableLabel}</span>
                    <span aria-hidden="true" className="text-stone-400">
                      ·
                    </span>
                    <span className="tabular-nums">{selectedCell.reservation.slotTime}</span>
                  </div>
                  <p className="mt-1 text-stone-500">
                    From:{' '}
                    <span className="font-medium text-stone-700">
                      {selectedCell.reservation.source || 'Phone'}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    Status: {selectedCell.reservation.status}
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    Guests: {selectedCell.reservation.partySize}
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    v{selectedCell.reservation.version}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedCell.reservation.status === 'HELD' && (
                    <motion.button
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => runTransition(selectedCell.reservation, 'confirm')}
                      className="rounded-md bg-[#0F4C5C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0A3642] disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      Confirm
                    </motion.button>
                  )}
                  {selectedCell.reservation.status === 'CONFIRMED' && (
                    <motion.button
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => runTransition(selectedCell.reservation, 'seat')}
                      className="rounded-md bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      Mark Seated
                    </motion.button>
                  )}
                  {selectedCell.reservation.status === 'SEATED' && (
                    <motion.button
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => runTransition(selectedCell.reservation, 'complete')}
                      className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      Finish
                    </motion.button>
                  )}
                  {(selectedCell.reservation.status === 'HELD' ||
                    selectedCell.reservation.status === 'CONFIRMED') && (
                    <motion.button
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => runTransition(selectedCell.reservation, 'cancel')}
                      className="rounded-md border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      Cancel Booking
                    </motion.button>
                  )}
                  <motion.button
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setSelectedCell(null)}
                    className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100 whitespace-nowrap shrink-0"
                  >
                    Dismiss
                  </motion.button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        </>
        )}
      </motion.div>
    </div>
  );
}
