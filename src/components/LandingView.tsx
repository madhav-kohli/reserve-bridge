import { motion } from 'framer-motion';
import {
  ArrowRight,
  CalendarCheck2,
  ChefHat,
  QrCode,
  ReceiptIndianRupee,
  ShieldCheck,
} from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip } from 'recharts';
import heroCourtyard from '../assets/images/indian_courtyard_restaurant_1798465827020.jpg';

const PULSE_DATA = [
  { t: '18:00', sales: 6400 },
  { t: '18:30', sales: 11200 },
  { t: '19:00', sales: 18900 },
  { t: '19:30', sales: 26400 },
  { t: '20:00', sales: 35800 },
  { t: '20:30', sales: 42680 },
];

interface LandingViewProps {
  onStartFree: () => void;
  onSignIn: () => void;
}

const MODULES = [
  {
    icon: QrCode,
    title: 'Booking Link & QR',
    body: 'Share one link on Google Maps, Instagram, or WhatsApp. Guests book in 15 seconds — no account or app download.',
    stripe: 'from-[#0F4C5C] to-[#0D9488]',
    iconBg: 'bg-teal-50 text-[#0F4C5C]',
  },
  {
    icon: CalendarCheck2,
    title: 'Zero Double-Bookings',
    body: 'Every table slot is atomically locked at the database level, even when walk-ins, Zomato, and your QR link hit at once.',
    stripe: 'from-[#EA580C] to-[#F59E0B]',
    iconBg: 'bg-orange-50 text-[#C2410C]',
  },
  {
    icon: ChefHat,
    title: 'Live POS & Kitchen KOT',
    body: 'Seat a table, tap dishes with veg/non-veg tags and notes, and fire instant kitchen tickets to the pass.',
    stripe: 'from-[#4F46E5] to-[#7C3AED]',
    iconBg: 'bg-indigo-50 text-indigo-700',
  },
  {
    icon: ReceiptIndianRupee,
    title: 'GST Bills & Shift Close',
    body: 'Automatic 5% CGST/SGST billing, UPI/Card/Cash settlement, auto-clearing tables, and real daily revenue reports.',
    stripe: 'from-[#059669] to-[#10B981]',
    iconBg: 'bg-emerald-50 text-emerald-700',
  },
];

const STEPS = [
  { step: '01', label: 'Guest scans QR', desc: 'Picks open slot & party size — instant table lock.' },
  { step: '02', label: 'Host seats table', desc: 'Live floor turns from Booked to Dining in one tap.' },
  { step: '03', label: 'Order hits kitchen', desc: 'KOT ticket appears live with prep timer & notes.' },
  { step: '04', label: 'Bill clears table', desc: 'Collect UPI / Card / Cash with GST & free the slot.' },
];

export function LandingView({ onStartFree, onSignIn }: LandingViewProps) {
  return (
    <div className="min-h-screen bg-white text-stone-900">
      {/* Clean Odoo-style SaaS Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F4C5C] whitespace-nowrap">
              Reserve<span className="text-[#C2410C]">Bridge</span>
            </span>
            <nav className="hidden items-center gap-6 text-sm font-medium text-stone-600 md:flex">
              <a href="#modules" className="hover:text-[#0F4C5C] whitespace-nowrap">
                Modules
              </a>
              <a href="#workflow" className="hover:text-[#0F4C5C] whitespace-nowrap">
                How service flows
              </a>
              <a href="#preview" className="hover:text-[#0F4C5C] whitespace-nowrap">
                Preview
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-md px-3.5 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 whitespace-nowrap"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={onStartFree}
              className="rounded-md bg-[#0F4C5C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0A3642] whitespace-nowrap"
            >
              Try it free
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section with subtle animated color aura */}
      <section className="relative overflow-hidden">
        <motion.div
          aria-hidden="true"
          animate={{ x: [0, 36, 0], y: [0, -24, 0], scale: [1, 1.12, 1] }}
          transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-teal-400/20 blur-3xl"
        />
        <motion.div
          aria-hidden="true"
          animate={{ x: [0, -32, 0], y: [0, 20, 0], scale: [1.05, 0.94, 1.05] }}
          transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -top-16 right-1/4 h-72 w-72 rounded-full bg-orange-400/20 blur-3xl"
        />
        <div className="relative mx-auto max-w-5xl px-4 pb-16 pt-14 text-center sm:px-6 sm:pt-20 lg:px-8">
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="font-display text-4xl font-bold tracking-tight text-[#1C1917] sm:text-6xl lg:text-[64px] lg:leading-[1.06]"
        >
          Bookings &amp; POS{' '}
          <span
            className="font-normal italic text-[#C2410C]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            made for restaurants.
          </span>
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-stone-600 sm:text-lg"
        >
          One clean operating desk for Indian restaurants — shareable QR booking links, zero
          double-bookings, live table orders, kitchen tickets, and GST billing for multiple
          locations.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="mt-8 flex flex-wrap items-center justify-center gap-3"
        >
          <motion.button
            whileHover={{ scale: 1.04, y: -1 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={onStartFree}
            className="inline-flex items-center gap-2 rounded-md bg-[#C2410C] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] whitespace-nowrap"
          >
            Start now — It&apos;s free
            <ArrowRight className="h-4 w-4" />
          </motion.button>
          <motion.button
            whileHover={{ scale: 1.03, y: -1 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={onSignIn}
            className="rounded-md border border-stone-300 bg-stone-50 px-6 py-3 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-100 whitespace-nowrap"
          >
            Owner Sign In
          </motion.button>
        </motion.div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.35 }}
          className="mt-4 inline-flex items-center gap-1.5 text-xs text-stone-500"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C5C]" />
          Built for owners · Multi-restaurant accounts · No customer login required
        </motion.p>
        </div>
      </section>

      {/* Framed Product Preview */}
      <section id="preview" className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 28, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.65, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden rounded-xl border border-[#E7DFD1] bg-[#FAF7F2] shadow-sm"
        >
          {/* Mock Window Chrome */}
          <div className="flex items-center justify-between border-b border-[#E7DFD1] bg-white px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-stone-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-stone-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-stone-300" />
              <span className="ml-3 text-xs font-medium text-stone-500">
                Owner Desk · Dinner Service
              </span>
            </div>
            <span className="font-mono text-[11px] font-medium text-[#0F4C5C]">
              Live Sync · Zero Double-Booking
            </span>
          </div>

          <div className="grid grid-cols-1 gap-0 lg:grid-cols-12">
            {/* Left dining room context */}
            <div className="relative min-h-[260px] overflow-hidden lg:col-span-5">
              <motion.img
                src={heroCourtyard}
                alt="Evening restaurant dining courtyard"
                animate={{ scale: [1, 1.09, 1], x: [0, -10, 0] }}
                transition={{ duration: 15, repeat: Infinity, ease: 'easeInOut' }}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#081F25]/90 via-[#081F25]/35 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                <p className="text-xs font-medium text-amber-200">Public QR Booking Page</p>
                <p className="mt-1 text-lg font-semibold">Baoli Courtyard · Indiranagar</p>
                <p className="mt-1 text-xs text-teal-100/90">
                  Guests scan, pick 20:00 for 4, and get confirmation RB-4812 immediately.
                </p>
              </div>
            </div>

            {/* Right realistic operational snapshot */}
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 sm:p-6 lg:col-span-7">
              <motion.div
                animate={{ y: [0, -4, 0] }}
                transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
                className="rounded-lg border border-[#E7DFD1] bg-white p-4 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-900">Active Table · T2</span>
                  <span className="font-mono text-[11px] font-medium text-indigo-700">DINING</span>
                </div>
                <p className="mt-1 text-xs text-stone-500">Ananya Iyer · 4 guests · Zomato</p>
                <div className="mt-3 space-y-1.5 border-t border-stone-100 pt-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-stone-700">2 × Dal Bukhara</span>
                    <span className="font-mono tabular-nums text-stone-900">₹980</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-700">1 × Butter Chicken</span>
                    <span className="font-mono tabular-nums text-stone-900">₹590</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-700">4 × Garlic Naan</span>
                    <span className="font-mono tabular-nums text-stone-900">₹440</span>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-stone-200 pt-2.5 text-xs font-semibold">
                  <span className="text-[#0F4C5C]">Bill incl. 5% GST</span>
                  <span className="font-mono text-sm tabular-nums text-[#0F4C5C]">₹2,111</span>
                </div>
              </motion.div>

              <div className="flex flex-col gap-4">
                <motion.div
                  animate={{ y: [0, 4, 0] }}
                  transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
                  className="overflow-hidden rounded-lg border border-amber-200 bg-amber-50/75 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-amber-950">
                      KOT-204 · T2
                    </span>
                    <span className="text-[11px] font-medium text-amber-800">Cooking · 6m</span>
                  </div>
                  <p className="mt-2 text-xs text-amber-950">
                    1× Butter Chicken <span className="text-amber-700">(less spicy)</span>
                  </p>
                  <p className="mt-0.5 text-xs text-amber-950">4× Garlic Butter Naan</p>
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-amber-200/70">
                    <motion.div
                      animate={{ x: ['-30%', '100%'] }}
                      transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                      className="h-full w-2/5 rounded-full bg-amber-600"
                    />
                  </div>
                </motion.div>

                <motion.div
                  whileHover={{ y: -2 }}
                  className="rounded-lg border border-[#E7DFD1] bg-white p-4"
                >
                  <p className="text-[11px] font-medium text-stone-500">Tonight&apos;s Shift Pulse</p>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div>
                      <p className="font-mono text-lg font-semibold tabular-nums text-[#0F4C5C]">
                        ₹42,680
                      </p>
                      <p className="text-[11px] text-stone-500">Sales (UPI 64%)</p>
                    </div>
                    <div>
                      <p className="font-mono text-lg font-semibold tabular-nums text-stone-900">
                        68
                      </p>
                      <p className="text-[11px] text-stone-500">Guests served</p>
                    </div>
                  </div>
                  <div className="mt-2 h-16 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={PULSE_DATA} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="landingPulseGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#0D9488" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#0F4C5C" stopOpacity={0.0} />
                          </linearGradient>
                        </defs>
                        <Tooltip
                          formatter={(val) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Sales']}
                          contentStyle={{
                            borderRadius: '8px',
                            border: '1px solid #E7DFD1',
                            fontSize: '11px',
                            padding: '4px 8px',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="sales"
                          stroke="#0F4C5C"
                          strokeWidth={2}
                          fill="url(#landingPulseGrad)"
                          isAnimationActive={true}
                          animationDuration={1100}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </motion.div>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Modules Grid */}
      <section id="modules" className="border-t border-[#E7DFD1] bg-[#FAF7F2] py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F4C5C] sm:text-3xl">
              Everything a dining room needs — nothing bloated.
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              Skip spreadsheets, paper registers, and disconnected billing machines. Run every
              table from booking to final receipt in one place.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((m, i) => {
              const Icon = m.icon;
              return (
                <motion.div
                  key={m.title}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.42, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -6, transition: { duration: 0.18 } }}
                  className="overflow-hidden rounded-xl border border-[#E7DFD1] bg-white shadow-sm"
                >
                  <div className={`h-1.5 w-full bg-gradient-to-r ${m.stripe}`} />
                  <div className="p-6">
                    <div className={`inline-flex rounded-lg p-2.5 ${m.iconBg}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-stone-900">{m.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-stone-600">{m.body}</p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How Service Flows */}
      <section id="workflow" className="border-t border-[#E7DFD1] bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F4C5C] sm:text-3xl">
            Built for real dinner service, not CRUD forms.
          </h2>
          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <motion.div
                key={s.step}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.4, delay: i * 0.09, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ y: -3 }}
                className="border-t-2 border-[#0F4C5C] pt-4"
              >
                <span className="font-mono text-xs font-semibold text-[#C2410C]">{s.step}</span>
                <h3 className="mt-1.5 text-sm font-semibold text-stone-900">{s.label}</h3>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">{s.desc}</p>
              </motion.div>
            ))}
          </div>

          <div className="animate-rb-gradient-x mt-14 flex flex-col items-center justify-between gap-4 rounded-xl bg-gradient-to-r from-[#0F4C5C] via-[#1E3A8A] to-[#9A3412] px-6 py-8 text-white shadow-md sm:flex-row sm:px-10">
            <div>
              <h3 className="font-display text-xl font-semibold">
                Set up your first restaurant in under a minute.
              </h3>
              <p className="mt-1 text-sm text-teal-100/85">
                Comes ready with tables, a starter Indian menu, your QR booking link, and GST
                billing.
              </p>
            </div>
            <button
              type="button"
              onClick={onStartFree}
              className="rounded-md bg-[#C2410C] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] whitespace-nowrap shrink-0"
            >
              Create Owner Account
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-stone-200 bg-white py-6 text-center text-xs text-stone-500">
        <p>
          ReserveBridge · Reservations, QR Booking, POS, Kitchen Tickets &amp; GST Billing for
          Restaurants
        </p>
        <p className="mt-1.5 text-stone-600">
          Developed by <span className="font-semibold text-[#0F4C5C]">Madhav Kohli</span>
        </p>
      </footer>
    </div>
  );
}
