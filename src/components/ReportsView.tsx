import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import type { Restaurant, ShiftReport } from '../types/domain';

interface ReportsViewProps {
  restaurant: Restaurant | null;
  date: string;
  refreshToken: number;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

const CHANNEL_COLORS = [
  '#0F4C5C',
  '#C2410C',
  '#4F46E5',
  '#0D9488',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#2563EB',
];

const PAYMENT_COLORS: Record<'UPI' | 'CARD' | 'CASH', string> = {
  UPI: '#0F4C5C',
  CARD: '#C2410C',
  CASH: '#F59E0B',
};

const DISH_COLORS = ['#0F4C5C', '#0D9488', '#4F46E5', '#C2410C', '#D97706', '#E11D48'];

function formatInr(n: number): string {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export function ReportsView({ restaurant, date, refreshToken, onNotify }: ReportsViewProps) {
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    if (!restaurant?.id) return;
    setLoading(true);
    try {
      const res = await api.getShiftReport(restaurant.id, date);
      setReport(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load shift report.');
    } finally {
      setLoading(false);
    }
  }, [restaurant?.id, date, onNotify]);

  useEffect(() => {
    loadReport();
  }, [loadReport, refreshToken]);

  if (!restaurant) return null;

  const totalPaidSplit = report
    ? report.paymentSplit.UPI + report.paymentSplit.CARD + report.paymentSplit.CASH
    : 0;
  const pct = (val: number) => (totalPaidSplit > 0 ? Math.round((val / totalPaidSplit) * 100) : 0);

  const paymentData = report
    ? [
        { name: 'UPI', value: report.paymentSplit.UPI, color: PAYMENT_COLORS.UPI },
        { name: 'Card', value: report.paymentSplit.CARD, color: PAYMENT_COLORS.CARD },
        { name: 'Cash', value: report.paymentSplit.CASH, color: PAYMENT_COLORS.CASH },
      ].filter((d) => d.value > 0)
    : [];

  const sourceData = report
    ? report.bookingSources.map((s, idx) => ({
        source: s.source,
        count: s.count,
        color: CHANNEL_COLORS[idx % CHANNEL_COLORS.length],
      }))
    : [];

  const dishData = report
    ? report.topDishes.slice(0, 6).map((d, idx) => ({
        name: d.name.length > 18 ? `${d.name.slice(0, 17)}…` : d.name,
        fullName: d.name,
        revenue: Math.round(d.revenue),
        qty: d.qty,
        color: DISH_COLORS[idx % DISH_COLORS.length],
      }))
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F4C5C]">Day Summary</h1>
          <p className="text-xs text-stone-600">
            Live revenue, GST collected, payment split, top dishes, and booking channels for{' '}
            {restaurant.name} ({date}).
          </p>
        </div>
        <motion.button
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.95 }}
          type="button"
          onClick={loadReport}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#D6CCBA] bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-[#FAF7F2] whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </motion.button>
      </div>

      {loading && !report ? (
        <div className="rounded-lg border border-[#E7DFD1] bg-white p-10 text-center text-xs text-stone-500">
          Calculating shift summary…
        </div>
      ) : (
        report && (
          <>
            {/* Vibrant Animated KPI Cards */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[
                {
                  label: "Today's Sales",
                  value: formatInr(report.totalRevenue),
                  sub: `${report.paidBillCount} paid bills`,
                  gradient: 'from-[#0F4C5C] to-[#0D9488]',
                  bg: 'bg-teal-50/45',
                  text: 'text-[#0F4C5C]',
                },
                {
                  label: 'Open Tables Value',
                  value: formatInr(report.pendingBillValue),
                  sub: `${report.openTableCount} active · ${report.activeKots} KOTs`,
                  gradient: 'from-[#C2410C] to-[#F59E0B]',
                  bg: 'bg-orange-50/50',
                  text: 'text-[#C2410C]',
                },
                {
                  label: 'Avg Bill / Guests',
                  value: formatInr(report.avgCheck),
                  sub: `${report.activeCovers} covers · ${report.totalBookings} bookings`,
                  gradient: 'from-[#4F46E5] to-[#7C3AED]',
                  bg: 'bg-indigo-50/45',
                  text: 'text-indigo-800',
                },
                {
                  label: 'GST Collected (5%)',
                  value: `₹${report.totalGst.toFixed(2)}`,
                  sub: `Discounts: ${formatInr(report.totalDiscounts)}`,
                  gradient: 'from-[#059669] to-[#10B981]',
                  bg: 'bg-emerald-50/45',
                  text: 'text-emerald-800',
                },
              ].map((kpi, i) => (
                <motion.div
                  key={kpi.label}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: i * 0.07, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3, transition: { duration: 0.18 } }}
                  className={`overflow-hidden rounded-xl border border-[#E7DFD1] ${kpi.bg} shadow-sm`}
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${kpi.gradient}`} />
                  <div className="p-5">
                    <p className="text-xs font-medium text-stone-600">{kpi.label}</p>
                    <p className={`mt-1 font-mono text-2xl font-bold tabular-nums ${kpi.text}`}>
                      {kpi.value}
                    </p>
                    <p className="mt-1 text-[11px] text-stone-500">{kpi.sub}</p>
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Interactive Animated Charts Row */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Payment Mode Donut Chart */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.18 }}
                className="rounded-xl border border-[#E7DFD1] bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-stone-900">Payment Mode Split</h2>
                  <span className="font-mono text-xs tabular-nums text-stone-500">
                    {formatInr(totalPaidSplit)} total
                  </span>
                </div>

                {paymentData.length === 0 ? (
                  <div className="flex h-56 flex-col items-center justify-center text-center">
                    <div className="h-28 w-28 rounded-full border-[14px] border-stone-100" />
                    <p className="mt-3 text-xs text-stone-500">
                      Settle a bill in POS to animate payment mode share.
                    </p>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                    <div className="relative h-56 sm:col-span-7">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={paymentData}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={56}
                            outerRadius={84}
                            paddingAngle={4}
                            cornerRadius={6}
                            isAnimationActive={true}
                            animationDuration={850}
                          >
                            {paymentData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} stroke="none" />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val) => [formatInr(Number(val)), 'Collected']}
                            contentStyle={{
                              borderRadius: '10px',
                              border: '1px solid #E7DFD1',
                              fontSize: '12px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[11px] text-stone-500">Settled</span>
                        <span className="font-mono text-base font-bold tabular-nums text-[#0F4C5C]">
                          {formatInr(totalPaidSplit)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-3 text-xs sm:col-span-5">
                      {(['UPI', 'CARD', 'CASH'] as const).map((mode) => (
                        <div key={mode} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 font-medium text-stone-700">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: PAYMENT_COLORS[mode] }}
                              />
                              {mode === 'CARD' ? 'Card' : mode === 'CASH' ? 'Cash' : 'UPI'}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-stone-900">
                              {pct(report.paymentSplit[mode])}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${pct(report.paymentSplit[mode])}%` }}
                              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                              className="h-full rounded-full"
                              style={{ backgroundColor: PAYMENT_COLORS[mode] }}
                            />
                          </div>
                          <p className="font-mono text-[11px] tabular-nums text-stone-500">
                            {formatInr(report.paymentSplit[mode])}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>

              {/* Booking Channels Bar Chart */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.25 }}
                className="rounded-xl border border-[#E7DFD1] bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-stone-900">Where Bookings Came From</h2>
                  <span className="font-mono text-xs tabular-nums text-stone-500">
                    {report.totalBookings} total
                  </span>
                </div>

                {sourceData.length === 0 ? (
                  <div className="flex h-56 items-center justify-center text-xs text-stone-500">
                    No bookings recorded today yet.
                  </div>
                ) : (
                  <div className="mt-3 h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={sourceData}
                        margin={{ top: 10, right: 12, left: -18, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFE9DD" vertical={false} />
                        <XAxis
                          dataKey="source"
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
                          cursor={{ fill: '#FAF7F2' }}
                          formatter={(val) => [`${val} bookings`, 'Source']}
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #E7DFD1',
                            fontSize: '12px',
                          }}
                        />
                        <Bar
                          dataKey="count"
                          radius={[8, 8, 2, 2]}
                          maxBarSize={44}
                          isAnimationActive={true}
                          animationDuration={850}
                        >
                          {sourceData.map((entry) => (
                            <Cell key={entry.source} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </motion.div>
            </div>

            {/* Top Dishes Visual Chart + Recent Paid Bills */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.3 }}
                className="rounded-xl border border-[#E7DFD1] bg-white p-5 shadow-sm"
              >
                <h2 className="text-sm font-semibold text-stone-900">Top Selling Dishes (₹)</h2>
                {dishData.length === 0 ? (
                  <div className="flex h-56 items-center justify-center text-xs text-stone-500">
                    Settle a bill in POS to see dish revenue chart.
                  </div>
                ) : (
                  <div className="mt-3 h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={dishData}
                        layout="vertical"
                        margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFE9DD" horizontal={false} />
                        <XAxis
                          type="number"
                          tickFormatter={(v) => `₹${v}`}
                          tick={{ fontSize: 11, fill: '#78716C' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={118}
                          tick={{ fontSize: 11, fill: '#44403C' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: '#FAF7F2' }}
                          formatter={(val, _name, item) => [
                            `${formatInr(Number(val))} (${item.payload.qty} sold)`,
                            item.payload.fullName,
                          ]}
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #E7DFD1',
                            fontSize: '12px',
                          }}
                        />
                        <Bar
                          dataKey="revenue"
                          radius={[0, 8, 8, 0]}
                          maxBarSize={26}
                          isAnimationActive={true}
                          animationDuration={900}
                        >
                          {dishData.map((entry) => (
                            <Cell key={entry.fullName} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </motion.div>

              {/* Recent Settled Bills */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.35 }}
                className="overflow-hidden rounded-xl border border-[#E7DFD1] bg-white shadow-sm"
              >
                <div className="border-b border-[#E7DFD1] px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-stone-900">Recent Paid Bills</h2>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E7DFD1] bg-[#F5F0E6] font-medium text-stone-700">
                    <tr>
                      <th className="px-4 py-2.5">Bill</th>
                      <th className="px-4 py-2.5">Table</th>
                      <th className="px-4 py-2.5">Mode</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE9DD]">
                    {report.recentBills.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-10 text-center text-stone-500">
                          No bills settled today yet.
                        </td>
                      </tr>
                    ) : (
                      report.recentBills.map((b, i) => (
                        <motion.tr
                          key={b.id}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.05 * i }}
                          className="hover:bg-[#FAF7F2]"
                        >
                          <td className="px-4 py-2.5 font-mono text-stone-700">{b.orderNumber}</td>
                          <td className="px-4 py-2.5 font-medium text-stone-900">{b.tableCode}</td>
                          <td className="px-4 py-2.5 font-medium text-stone-700">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor:
                                    PAYMENT_COLORS[
                                      (b.paymentMethod as 'UPI' | 'CARD' | 'CASH') || 'UPI'
                                    ],
                                }}
                              />
                              {b.paymentMethod}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0F4C5C]">
                            {formatInr(b.grandTotal)}
                          </td>
                        </motion.tr>
                      ))
                    )}
                  </tbody>
                </table>
              </motion.div>
            </div>
          </>
        )
      )}
    </div>
  );
}
