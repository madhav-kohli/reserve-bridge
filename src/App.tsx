import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  ChefHat,
  ClipboardList,
  Database,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  QrCode,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { useCallback, useEffect, useState } from 'react';
import { ConcurrencyLabView } from './components/ConcurrencyLabView';
import { CreateRestaurantView } from './components/CreateRestaurantView';
import { FloorBoardView } from './components/FloorBoardView';
import { KitchenView } from './components/KitchenView';
import { LandingView } from './components/LandingView';
import { NewReservationModal } from './components/NewReservationModal';
import { OnlineChannelsView } from './components/OnlineChannelsView';
import { OwnerAuthScreen } from './components/OwnerAuthScreen';
import { PosView } from './components/PosView';
import { PublicBookingPage } from './components/PublicBookingPage';
import { ReportsView } from './components/ReportsView';
import { ReservationsLedgerView } from './components/ReservationsLedgerView';
import { TransactionsAuditView } from './components/TransactionsAuditView';
import { WaitlistRulesView } from './components/WaitlistRulesView';
import { useRealtimeEvents } from './hooks/useRealtimeEvents';
import { api, setAuthToken, setOnUnauthorized } from './services/api';
import type {
  AuthSession,
  AuthUser,
  AvailabilityPayload,
  EngineStatus,
  Reservation,
  Restaurant,
} from './types/domain';

type WorkspaceTab =
  | 'tables'
  | 'pos'
  | 'kitchen'
  | 'bookings'
  | 'channels'
  | 'reports'
  | 'waitlist'
  | 'stress'
  | 'activity';

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function getPublicSlugFromUrl(): string | null {
  const match = window.location.pathname.match(/^\/book\/([^/]+)\/?$/);
  if (match && match[1]) return decodeURIComponent(match[1]);
  const params = new URLSearchParams(window.location.search);
  const querySlug = params.get('book');
  return querySlug ? querySlug.trim() : null;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'tables', label: 'Tables', icon: LayoutGrid },
  { id: 'pos', label: 'POS & Billing', icon: UtensilsCrossed },
  { id: 'kitchen', label: 'Kitchen (KOT)', icon: ChefHat },
  { id: 'bookings', label: 'Bookings', icon: ClipboardList },
  { id: 'channels', label: 'Booking Link & QR', icon: QrCode },
  { id: 'reports', label: 'Day Summary', icon: BarChart3 },
  { id: 'waitlist', label: 'Waitlist & Rules', icon: CalendarClock },
  { id: 'stress', label: 'Stress Test', icon: Activity },
  { id: 'activity', label: 'Activity Log', icon: Database },
];

export default function App() {
  const publicSlug = getPublicSlugFromUrl();
  if (publicSlug) {
    return <PublicBookingPage slug={publicSlug} />;
  }

  return <OwnerPortal />;
}

function OwnerPortal() {
  const [entryMode, setEntryMode] = useState<'landing' | 'login' | 'register'>('landing');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tables');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [myRestaurants, setMyRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
  const [loadingRestaurants, setLoadingRestaurants] = useState(false);
  const [addRestaurantOpen, setAddRestaurantOpen] = useState(false);
  const [posTableId, setPosTableId] = useState<string | null>(null);

  const [date, setDate] = useState(getTodayIso);
  const [availability, setAvailability] = useState<AvailabilityPayload | null>(null);
  const [engine, setEngine] = useState<EngineStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTableId, setModalTableId] = useState<string | undefined>(undefined);
  const [modalSlotTime, setModalSlotTime] = useState<string | undefined>(undefined);

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const notify = useCallback((kind: 'success' | 'error', message: string) => {
    setToast({ kind, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  }, []);

  useEffect(() => {
    api
      .getHealth()
      .then((healthRes) => setEngine(healthRes.engine))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthToken(null);
      setAuthUser(null);
      setMyRestaurants([]);
      setSelectedRestaurantId('');
      setAvailability(null);
      setAddRestaurantOpen(false);
      setEntryMode('login');
      notify('error', 'Your session expired. Please sign in again.');
    });
    return () => setOnUnauthorized(null);
  }, [notify]);

  const refreshAll = useCallback(
    async (overrideRestId?: string, overrideDate?: string) => {
      const restId = overrideRestId || selectedRestaurantId;
      const d = overrideDate || date;
      if (!restId) return;
      try {
        const [health, avail] = await Promise.all([
          api.getHealth(),
          api.getAvailability(restId, d),
        ]);
        setEngine(health.engine);
        setAvailability(avail);
        setMyRestaurants((prev) =>
          prev.map((r) => (r.id === avail.restaurant.id ? avail.restaurant : r))
        );
        setRefreshToken((n) => n + 1);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to refresh data.');
      }
    },
    [selectedRestaurantId, date, notify]
  );

  useEffect(() => {
    if (!authUser || !selectedRestaurantId) return;
    setLoading(true);
    api
      .getAvailability(selectedRestaurantId, date)
      .then((res) => setAvailability(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [authUser, selectedRestaurantId, date]);

  // Real-time WebSocket updates for bookings, POS checks, Kitchen KOT, and bill payments
  const { connected: wsConnected } = useRealtimeEvents((event) => {
    if (!authUser) return;
    const evRestId =
      typeof event.payload?.restaurantId === 'string' ? event.payload.restaurantId : '';
    if (evRestId && !authUser.restaurantIds.includes(evRestId)) return;

    if (event.type === 'channel.booking_received') {
      const source = String(event.payload?.source || 'Online');
      const guest = String(event.payload?.guestName || 'Guest');
      const code = String(event.payload?.confirmationCode || '');
      const restName = myRestaurants.find((r) => r.id === evRestId)?.name;
      notify(
        'success',
        `New ${source} booking${restName ? ` at ${restName}` : ''}: ${guest} (${code})`
      );
    } else if (event.type === 'kot.updated') {
      const tbl = String(event.payload?.tableCode || '');
      const status = String(event.payload?.status || 'NEW');
      if (status === 'READY') {
        notify('success', `Kitchen order READY for Table ${tbl}!`);
      }
    } else if (event.type === 'order.paid') {
      const tbl = String(event.payload?.tableCode || '');
      notify('success', `Bill settled for Table ${tbl} — table cleared.`);
    }

    if (event.type === 'state.reset') {
      setAuthToken(null);
      setAuthUser(null);
      setMyRestaurants([]);
      setSelectedRestaurantId('');
      setAvailability(null);
      setEntryMode('landing');
      return;
    }

    if (!evRestId || evRestId === selectedRestaurantId) {
      refreshAll();
    }
  });

  const handleAuthenticated = async (session: AuthSession, isNewAccount: boolean) => {
    setAuthToken(session.token);
    setAuthUser(session.user);
    setActiveTab('tables');
    setLoadingRestaurants(true);
    try {
      const res = await api.getMyRestaurants();
      setMyRestaurants(res.restaurants);
      const firstId = res.restaurants[0]?.id || '';
      setSelectedRestaurantId(firstId);
      if (firstId) {
        await refreshAll(firstId, date);
        notify(
          'success',
          `Signed in to ${res.restaurants[0].name}${
            res.restaurants.length > 1 ? ` (${res.restaurants.length} locations)` : ''
          }.`
        );
      } else if (isNewAccount) {
        notify('success', `Welcome, ${session.user.name}. Add your first restaurant to get started.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not load your restaurants.');
    } finally {
      setLoadingRestaurants(false);
    }
  };

  const handleRestaurantCreated = async (result: {
    restaurant: Restaurant;
    tablesCreated: number;
    sampleBookingsCreated: number;
    user: AuthUser;
    token: string;
  }) => {
    setAuthToken(result.token);
    setAuthUser(result.user);
    setMyRestaurants((prev) =>
      prev.some((r) => r.id === result.restaurant.id) ? prev : [...prev, result.restaurant]
    );
    setSelectedRestaurantId(result.restaurant.id);
    setAddRestaurantOpen(false);
    setActiveTab('tables');
    await refreshAll(result.restaurant.id, date);
    notify(
      'success',
      `Added ${result.restaurant.name} with ${result.tablesCreated} tables, a starter menu, and your live booking QR link.`
    );
  };

  const handleSwitchRestaurant = (nextId: string) => {
    if (!nextId || nextId === selectedRestaurantId) return;
    setSelectedRestaurantId(nextId);
    setPosTableId(null);
    setAvailability(null);
    const chosen = myRestaurants.find((r) => r.id === nextId);
    if (chosen) {
      notify('success', `Switched to ${chosen.name}.`);
    }
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setAuthUser(null);
    setMyRestaurants([]);
    setSelectedRestaurantId('');
    setPosTableId(null);
    setAvailability(null);
    setAddRestaurantOpen(false);
    setActiveTab('tables');
    setEntryMode('landing');
    notify('success', 'Signed out cleanly.');
  };

  const openNewModal = (tableId?: string, slotTime?: string) => {
    setModalTableId(tableId);
    setModalSlotTime(slotTime);
    setModalOpen(true);
  };

  const handleCreated = async (reservation: Reservation, _txId: string, replayed: boolean) => {
    notify(
      'success',
      replayed
        ? `Returned existing booking ${reservation.confirmationCode}.`
        : `Saved ${reservation.confirmationCode} (${reservation.status}) for ${reservation.guestName}.`
    );
    await refreshAll();
  };

  const toastBanner = toast && (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 top-0 z-[60] border-b px-4 py-2.5 text-center text-xs font-medium ${
        toast.kind === 'success'
          ? 'border-teal-200 bg-teal-50 text-teal-950'
          : 'border-rose-200 bg-rose-50 text-rose-900'
      }`}
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
        <span className="flex-1 text-center">{toast.message}</span>
        <button
          type="button"
          onClick={() => setToast(null)}
          className="text-current opacity-70 hover:opacity-100"
          aria-label="Dismiss notification"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  // Public Odoo-inspired Landing Page or Owner Auth
  if (!authUser) {
    if (entryMode === 'landing') {
      return (
        <>
          {toastBanner}
          <LandingView
            onStartFree={() => setEntryMode('register')}
            onSignIn={() => setEntryMode('login')}
          />
        </>
      );
    }
    return (
      <>
        {toastBanner}
        <OwnerAuthScreen
          initialMode={entryMode}
          onBackHome={() => setEntryMode('landing')}
          onAuthenticated={handleAuthenticated}
        />
      </>
    );
  }

  if (loadingRestaurants) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] text-sm text-stone-600">
        Loading your restaurants…
      </div>
    );
  }

  if (myRestaurants.length === 0) {
    return (
      <>
        {toastBanner}
        <CreateRestaurantView
          mode="onboarding"
          ownerName={authUser.name}
          onCreated={handleRestaurantCreated}
          onSignOut={handleSignOut}
        />
      </>
    );
  }

  const currentRestaurant =
    (availability?.restaurant?.id === selectedRestaurantId ? availability.restaurant : null) ||
    myRestaurants.find((r) => r.id === selectedRestaurantId) ||
    myRestaurants[0];
  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const renderRestaurantSwitcher = (compact = false) => (
    <div className="space-y-2 border-b border-white/10 p-3">
      <label className="block">
        <span className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-teal-200/80">
          <Building2 className="h-3 w-3" />
          Restaurant ({myRestaurants.length})
        </span>
        <select
          value={selectedRestaurantId}
          onChange={(e) => {
            handleSwitchRestaurant(e.target.value);
            if (compact) setMobileNavOpen(false);
          }}
          className="w-full rounded-md border border-white/20 bg-[#0A2229] px-2.5 py-2 text-xs font-medium text-white focus:border-amber-300 focus:outline-none"
        >
          {myRestaurants.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {r.city}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => {
          setAddRestaurantOpen(true);
          if (compact) setMobileNavOpen(false);
        }}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-white/15 whitespace-nowrap"
      >
        <Plus className="h-3.5 w-3.5" />
        Add Restaurant
      </button>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
    <div className="rb-mesh-canvas flex min-h-screen text-stone-900">
      {/* Deep Peacock Teal Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:bg-gradient-to-b lg:from-[#0C2E38] lg:via-[#0E3A47] lg:to-[#132A43] lg:text-teal-50">
        <div className="flex h-16 items-center border-b border-white/10 px-6">
          <span className="font-display animate-rb-gradient-x whitespace-nowrap shrink-0 bg-gradient-to-r from-white via-amber-200 to-teal-200 bg-clip-text text-lg font-extrabold tracking-tight text-transparent">
            ReserveBridge
          </span>
        </div>

        {renderRestaurantSwitcher(false)}

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-white' : 'text-teal-100/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="rb-sidebar-active"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="animate-rb-gradient-x absolute inset-0 rounded-md bg-gradient-to-r from-[#EA580C] via-[#C2410C] to-[#D97706] shadow-md shadow-orange-950/30"
                    aria-hidden="true"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4 shrink-0" />
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs text-teal-100/85">
          <p className="truncate font-semibold text-white">{currentRestaurant?.name}</p>
          <p className="mt-0.5 truncate text-[11px] text-amber-200/90">
            {authUser.name} · {authUser.email}
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
          <p className="mt-3 text-[11px] text-teal-200/65">
            {engine?.mode === 'mongodb-replica-set' ? 'MongoDB' : 'Local ACID Store'}
            {' · '}
            {wsConnected ? 'Live updates on' : 'Reconnecting…'}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-stone-950/50"
              onClick={() => setMobileNavOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative flex w-64 max-w-[82vw] flex-col bg-[#0E2C34] text-white shadow-xl"
            >
              <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
                <span className="font-display text-lg font-bold tracking-tight">ReserveBridge</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded-md p-2 text-teal-100 hover:bg-white/10"
                  aria-label="Close navigation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {renderRestaurantSwitcher(true)}

              <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium ${
                        active
                          ? 'bg-[#C2410C] text-white'
                          : 'text-teal-100/85 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="border-t border-white/10 p-4">
                <button
                  type="button"
                  onClick={() => {
                    handleSignOut();
                    setMobileNavOpen(false);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-white/20 px-3 py-2 text-xs font-medium text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E7DFD1] bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div
            aria-hidden="true"
            className="animate-rb-gradient-x pointer-events-none absolute inset-x-0 top-0 h-[3px]"
            style={{
              backgroundImage:
                'linear-gradient(90deg, #0F4C5C, #0D9488, #4F46E5, #EA580C, #F59E0B, #0F4C5C)',
            }}
          />
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-md p-2 text-stone-600 hover:bg-stone-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden truncate text-stone-500 sm:inline whitespace-nowrap">
                {currentRestaurant?.name}
              </span>
              <span className="hidden text-stone-300 sm:inline" aria-hidden="true">
                /
              </span>
              <motion.span
                key={activeNavItem.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="truncate font-semibold text-[#0F4C5C] whitespace-nowrap"
              >
                {activeNavItem.label}
              </motion.span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setActiveTab('pos')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs font-medium text-[#0F4C5C] transition-colors hover:bg-teal-100/70 whitespace-nowrap shrink-0"
            >
              <UtensilsCrossed className="h-3.5 w-3.5" />
              Open POS
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => openNewModal()}
              className="animate-rb-gradient-x inline-flex items-center gap-1.5 rounded-md bg-gradient-to-r from-[#EA580C] via-[#C2410C] to-[#D97706] px-3.5 py-2 text-xs font-medium text-white shadow-sm shadow-orange-900/20 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New Booking
            </motion.button>
          </div>
        </header>

        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.message}
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              role="status"
              aria-live="polite"
              className={`border-b px-4 py-2.5 text-xs font-medium sm:px-6 lg:px-8 ${
                toast.kind === 'success'
                  ? 'border-teal-200 bg-teal-50 text-teal-950'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="flex items-center justify-between gap-4">
                <span>{toast.message}</span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="text-current opacity-70 hover:opacity-100"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${selectedRestaurantId}-${activeTab}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'tables' && (
                <FloorBoardView
                  availability={availability}
                  loading={loading}
                  date={date}
                  onDateChange={setDate}
                  onOpenNewModal={openNewModal}
                  onOpenPos={(tblId) => {
                    setPosTableId(tblId);
                    setActiveTab('pos');
                  }}
                  onRefresh={refreshAll}
                  onNotify={notify}
                  isAuthenticated={true}
                  onRequireAuth={() => {}}
                />
              )}

              {activeTab === 'pos' && (
                <PosView
                  restaurant={currentRestaurant}
                  availability={availability}
                  initialTableId={posTableId}
                  refreshToken={refreshToken}
                  onChanged={refreshAll}
                  onNotify={notify}
                />
              )}

              {activeTab === 'kitchen' && (
                <KitchenView
                  restaurant={currentRestaurant}
                  refreshToken={refreshToken}
                  onNotify={notify}
                />
              )}

              {activeTab === 'bookings' && (
                <ReservationsLedgerView
                  restaurantId={selectedRestaurantId}
                  refreshToken={refreshToken}
                  onChanged={refreshAll}
                  onNotify={notify}
                />
              )}

              {activeTab === 'channels' && (
                <OnlineChannelsView
                  restaurant={currentRestaurant}
                  defaultDate={date}
                  refreshToken={refreshToken}
                  onBookingReceived={refreshAll}
                  onNotify={notify}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView
                  restaurant={currentRestaurant}
                  date={date}
                  refreshToken={refreshToken}
                  onNotify={notify}
                />
              )}

              {activeTab === 'waitlist' && (
                <WaitlistRulesView
                  restaurant={currentRestaurant}
                  tables={availability?.tables || []}
                  defaultDate={date}
                  refreshToken={refreshToken}
                  onChanged={refreshAll}
                  onNotify={notify}
                />
              )}

              {activeTab === 'stress' && (
                <ConcurrencyLabView
                  restaurant={currentRestaurant}
                  tables={availability?.tables || []}
                  defaultDate={date}
                  onAfterRun={refreshAll}
                  onNotify={notify}
                />
              )}

              {activeTab === 'activity' && (
                <TransactionsAuditView
                  restaurantId={selectedRestaurantId}
                  refreshToken={refreshToken}
                  onNotify={notify}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <NewReservationModal
        open={modalOpen}
        restaurant={currentRestaurant}
        tables={availability?.tables || []}
        defaultDate={date}
        defaultTableId={modalTableId}
        defaultSlotTime={modalSlotTime}
        onClose={() => setModalOpen(false)}
        onCreated={handleCreated}
      />

      {addRestaurantOpen && (
        <CreateRestaurantView
          mode="modal"
          ownerName={authUser.name}
          onCreated={handleRestaurantCreated}
          onCancel={() => setAddRestaurantOpen(false)}
        />
      )}
    </div>
    </MotionConfig>
  );
}
