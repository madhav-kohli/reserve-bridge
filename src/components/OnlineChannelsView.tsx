import { Check, Copy, ExternalLink, KeyRound, QrCode, Send, Trash2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '../services/api';
import type { ChannelName, Restaurant, SafeApiKey } from '../types/domain';

interface OnlineChannelsViewProps {
  restaurant: Restaurant | null;
  defaultDate: string;
  refreshToken: number;
  onBookingReceived: () => Promise<void>;
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

const CHANNELS: ChannelName[] = ['Zomato', 'Website', 'EazyDiner', 'Google Reserve', 'WhatsApp'];

export function OnlineChannelsView({
  restaurant,
  defaultDate,
  refreshToken,
  onBookingReceived,
  onNotify,
}: OnlineChannelsViewProps) {
  const [keys, setKeys] = useState<SafeApiKey[]>([]);
  const [endpointPath, setEndpointPath] = useState('/api/integrations/inbound-booking');
  const [newChannel, setNewChannel] = useState<ChannelName>('Zomato');
  const [newLabel, setNewLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [justCreatedKey, setJustCreatedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<'key' | 'curl' | 'link' | null>(null);

  // Test incoming partner booking state
  const [simChannel, setSimChannel] = useState<ChannelName>('Zomato');
  const [simGuest, setSimGuest] = useState('Ishaan Verma');
  const [simPhone, setSimPhone] = useState('+91 98204 77119');
  const [simEmail, setSimEmail] = useState('ishaan.verma@example.in');
  const [simParty, setSimParty] = useState(2);
  const [simSlot, setSimSlot] = useState(restaurant?.openSlots[0] || '20:30');
  const [simAutoConfirm, setSimAutoConfirm] = useState(true);
  const [simulating, setSimulating] = useState(false);

  const loadKeys = async () => {
    if (!restaurant?.id) return;
    try {
      const res = await api.getChannelKeys(restaurant.id);
      setKeys(res.keys);
      setEndpointPath(res.endpointPath);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load channel API keys.');
    }
  };

  useEffect(() => {
    setJustCreatedKey(null);
    loadKeys();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id, refreshToken]);

  useEffect(() => {
    if (restaurant && !restaurant.openSlots.includes(simSlot)) {
      setSimSlot(restaurant.openSlots[restaurant.openSlots.length - 1] || '20:00');
    }
  }, [restaurant, simSlot]);

  const customDomainStorageKey = restaurant ? `rb-custom-domain-${restaurant.id}` : '';
  const envPublicOrigin =
    (import.meta.env.VITE_PUBLIC_BOOKING_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';
  const [customDomain, setCustomDomain] = useState<string>(() => {
    if (!customDomainStorageKey) return envPublicOrigin;
    try {
      return localStorage.getItem(customDomainStorageKey) || envPublicOrigin;
    } catch {
      return envPublicOrigin;
    }
  });
  const [editingDomain, setEditingDomain] = useState(false);
  const [domainDraft, setDomainDraft] = useState(customDomain);

  useEffect(() => {
    if (!customDomainStorageKey) return;
    try {
      const saved = localStorage.getItem(customDomainStorageKey) || envPublicOrigin;
      setCustomDomain(saved);
      setDomainDraft(saved);
    } catch {
      setCustomDomain(envPublicOrigin);
      setDomainDraft(envPublicOrigin);
    }
  }, [customDomainStorageKey, envPublicOrigin]);

  if (!restaurant) return null;

  const handleCreateKey = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api.createChannelKey({
        restaurantId: restaurant.id,
        channelName: newChannel,
        label: newLabel.trim() || `${newChannel} Connector`,
      });
      setJustCreatedKey(res.rawKey);
      setNewLabel('');
      onNotify('success', `Created API key for ${newChannel}. Copy it now — it won't be shown again.`);
      await loadKeys();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not create API key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (key: SafeApiKey) => {
    try {
      await api.revokeChannelKey(key.id);
      onNotify('success', `Revoked API key ${key.keyPrefix} (${key.label}).`);
      await loadKeys();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not revoke key.');
    }
  };

  const handleCopy = async (text: string, which: 'key' | 'curl' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      onNotify('error', 'Clipboard copy was blocked by the browser.');
    }
  };

  const handleSimulate = async (e: FormEvent) => {
    e.preventDefault();
    setSimulating(true);
    try {
      const res = await api.simulateChannelBooking({
        restaurantId: restaurant.id,
        channelName: simChannel,
        date: defaultDate,
        slotTime: simSlot,
        partySize: simParty,
        guestName: simGuest,
        guestEmail: simEmail,
        guestPhone: simPhone,
        autoConfirm: simAutoConfirm,
      });
      onNotify(
        'success',
        `New ${res.source} booking received: ${res.reservation.confirmationCode} (${res.reservation.guestName}). Check Tables or Bookings.`
      );
      await onBookingReceived();
    } catch (err) {
      if (err instanceof ApiClientError) {
        onNotify('error', `${err.code}: ${err.message}`);
      } else {
        onNotify('error', 'Could not send test booking.');
      }
    } finally {
      setSimulating(false);
    }
  };

  const fullUrl = `${window.location.origin}${endpointPath}`;
  const normalizedCustom = customDomain
    .trim()
    .replace(/\/+$/, '')
    .replace(/^(?!https?:\/\/)/, 'https://');
  const activeBaseUrl = customDomain.trim() ? normalizedCustom : window.location.origin;
  const bookingUrl = `${activeBaseUrl}/book/${restaurant.slug}`;
  const isPreviewHost =
    /ais-dev-|ais-pre-|\.run\.app|localhost|127\.0\.0\.1/i.test(activeBaseUrl);

  const handleSaveDomain = () => {
    const cleaned = domainDraft.trim().replace(/\/+$/, '');
    setCustomDomain(cleaned);
    try {
      if (cleaned) localStorage.setItem(customDomainStorageKey, cleaned);
      else localStorage.removeItem(customDomainStorageKey);
    } catch {
      // ignore storage errors
    }
    setEditingDomain(false);
    onNotify(
      'success',
      cleaned
        ? `QR code & share link updated to ${cleaned}`
        : 'Reset QR code back to current app URL.'
    );
  };
  const curlSnippet = `curl -X POST "${fullUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: ${justCreatedKey || 'rbk_YOUR_API_KEY'}" \\
  -H "Idempotency-Key: zomato-order-9042" \\
  -d '{
    "date": "${defaultDate}",
    "slotTime": "${simSlot}",
    "partySize": ${simParty},
    "guestName": "Ishaan Verma",
    "guestEmail": "ishaan.verma@example.in",
    "guestPhone": "+91 98204 77119",
    "autoConfirm": true
  }'`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#0F4C5C]">Booking Link &amp; QR</h1>
        <p className="text-xs text-stone-600">
          Share this zero-login booking link or print the QR code so guests reserve straight into{' '}
          {restaurant.name}&apos;s live table desk — no app or customer account needed.
        </p>
      </div>

      {/* Hero: Zero-Setup Guest Booking Link & QR Code */}
      <div className="grid grid-cols-1 items-center gap-6 rounded-xl border border-[#E7DFD1] bg-white p-6 shadow-sm md:grid-cols-12">
        <div className="flex flex-col items-center justify-center rounded-xl bg-gradient-to-br from-teal-50 via-white to-orange-50 p-5 ring-1 ring-teal-200/70 md:col-span-4">
          <div className="animate-rb-gradient-x relative rounded-xl bg-gradient-to-tr from-[#0F4C5C] via-[#4F46E5] to-[#EA580C] p-[3px] shadow-md">
            <div className="relative overflow-hidden rounded-[9px] bg-white p-3">
              <QRCodeSVG value={bookingUrl} size={156} fgColor="#0E2C34" bgColor="#FFFFFF" />
              <div
                aria-hidden="true"
                className="animate-rb-scan-line pointer-events-none absolute inset-x-2 top-3 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#EA580C] to-transparent shadow-[0_0_8px_#EA580C]"
              />
            </div>
          </div>
          <p className="mt-3 text-center text-xs font-semibold text-[#0F4C5C]">
            Scan to Book a Table
          </p>
          <p className="text-center text-[11px] text-stone-500">{restaurant.name}</p>
        </div>

        <div className="space-y-4 md:col-span-8">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C]">
              <QrCode className="h-3.5 w-3.5" />
              Ready to share everywhere
            </div>
            <h2 className="mt-1 text-lg font-semibold text-stone-900">
              Your Direct Guest Booking Page
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              Drop this link on your Google Business profile, Instagram bio, or WhatsApp auto-reply.
              Every confirmed booking locks a real table automatically and appears live on your
              Tables &amp; Bookings desk.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="flex-1 truncate rounded-md border border-[#D6CCBA] bg-[#FAF7F2] px-3 py-2.5 font-mono text-xs text-stone-800">
              {bookingUrl}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(bookingUrl, 'link')}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0F4C5C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0A3642] whitespace-nowrap"
            >
              {copied === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'link' ? 'Copied' : 'Copy Link'}
            </button>
            <a
              href={`/book/${restaurant.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#C2410C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#9A3412] whitespace-nowrap"
            >
              Test Guest Page
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Custom Domain Setting so QR never exposes preview hostnames */}
          <div className="rounded-lg border border-[#EFE9DD] bg-[#FAF7F2] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-stone-800">
                Branded QR Domain{' '}
                <span className="font-normal text-stone-500">
                  (hide preview URL when you publish)
                </span>
              </span>
              {!editingDomain && (
                <button
                  type="button"
                  onClick={() => {
                    setDomainDraft(customDomain);
                    setEditingDomain(true);
                  }}
                  className="font-semibold text-[#0F4C5C] hover:underline"
                >
                  {customDomain ? 'Edit domain' : 'Set custom domain'}
                </button>
              )}
            </div>

            {editingDomain ? (
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={domainDraft}
                  onChange={(e) => setDomainDraft(e.target.value)}
                  placeholder="https://book.yourrestaurant.com"
                  className="flex-1 rounded-md border border-[#D6CCBA] bg-white px-3 py-2 font-mono text-xs text-stone-900 focus:border-[#0F4C5C] focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSaveDomain}
                    className="rounded-md bg-[#0F4C5C] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0A3642]"
                  >
                    Save QR Domain
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingDomain(false)}
                    className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : isPreviewHost ? (
              <p className="mt-1.5 text-[11px] leading-relaxed text-amber-800">
                Your QR currently uses the temporary preview link so scanning works right now. Once
                you connect your own domain (e.g.{' '}
                <span className="font-mono font-medium">https://book.yourrestaurant.in</span>), set
                it here so the QR shows only your brand.
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-emerald-800">
                Clean branded QR active:{' '}
                <span className="font-mono font-medium">{activeBaseUrl}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Advanced: Partner API Keys & Test Booking */}
      <div className="pt-2">
        <h2 className="text-sm font-semibold text-[#0F4C5C]">
          Partner Integrations &amp; API Keys (Advanced)
        </h2>
        <p className="text-xs text-stone-500">
          For developers connecting Zomato, EazyDiner, Google Reserve, or your custom website directly to your booking engine.
        </p>
      </div>

      {/* Create Key + One-time Reveal */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <form
            onSubmit={handleCreateKey}
            className="rounded-lg border border-[#E7DFD1] bg-white p-5"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
              <KeyRound className="h-4 w-4 text-[#C2410C]" />
              Create Channel API Key
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Keys are stored as SHA-256 hashes and locked strictly to {restaurant.name}.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-stone-700">Booking Source</span>
                <select
                  value={newChannel}
                  onChange={(e) => setNewChannel(e.target.value as ChannelName)}
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                >
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="mb-1 block font-medium text-stone-700">Label</span>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Main Website Widget"
                  className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </label>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="rounded-md bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white hover:bg-[#0A3642] disabled:opacity-60 whitespace-nowrap"
              >
                {creating ? 'Creating…' : 'Create API Key'}
              </button>
            </div>
          </form>

          {justCreatedKey && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
              <p className="text-xs font-semibold text-amber-950">
                Copy this key now — for security, it will not be shown again
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="flex-1 truncate rounded border border-amber-200 bg-white px-3 py-2 font-mono text-xs text-stone-900">
                  {justCreatedKey}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(justCreatedKey, 'key')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700 whitespace-nowrap"
                >
                  {copied === 'key' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'key' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {/* Keys List */}
          <div className="overflow-hidden rounded-lg border border-[#E7DFD1] bg-white">
            <div className="border-b border-[#E7DFD1] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-stone-900">Active & Revoked Keys</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E7DFD1] bg-[#F5F0E6] font-medium text-stone-700">
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5">Label</th>
                    <th className="px-4 py-2.5">Key Prefix</th>
                    <th className="px-4 py-2.5 text-right">Bookings</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE9DD]">
                  {keys.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                        No channel API keys created yet for {restaurant.name}.
                      </td>
                    </tr>
                  ) : (
                    keys.map((k) => (
                      <tr key={k.id} className="hover:bg-[#FAF7F2]">
                        <td className="px-4 py-3 font-medium text-[#0F4C5C] whitespace-nowrap">
                          {k.channelName}
                        </td>
                        <td className="px-4 py-3 text-stone-700">{k.label}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-stone-500 whitespace-nowrap">
                          {k.keyPrefix}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-stone-700">
                          {k.totalBookings}
                        </td>
                        <td
                          className={`px-4 py-3 font-medium ${
                            k.isActive ? 'text-teal-800' : 'text-stone-400'
                          }`}
                        >
                          {k.isActive ? 'Active' : 'Revoked'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {k.isActive ? (
                            <button
                              type="button"
                              onClick={() => handleRevoke(k)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Revoke
                            </button>
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Send Test Booking */}
        <form
          onSubmit={handleSimulate}
          className="space-y-4 rounded-lg border border-[#E7DFD1] bg-white p-5 lg:col-span-5 h-fit"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <Send className="h-4 w-4 text-[#0F4C5C]" />
            Send Test Online Booking
          </div>
          <p className="text-xs text-stone-500">
            Pretends a client booked on {simChannel} and sends it through the exact same safe booking lock engine. It auto-picks the best open table.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-700">From Channel</span>
              <select
                value={simChannel}
                onChange={(e) => setSimChannel(e.target.value as ChannelName)}
                className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-sm"
              >
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-700">Time Slot</span>
              <select
                value={simSlot}
                onChange={(e) => setSimSlot(e.target.value)}
                className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 font-mono text-sm"
              >
                {restaurant.openSlots.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block text-xs">
              <span className="mb-1 block font-medium text-stone-700">Guest Name</span>
              <input
                type="text"
                value={simGuest}
                onChange={(e) => setSimGuest(e.target.value)}
                required
                className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-700">Guests</span>
              <input
                type="number"
                min={1}
                max={restaurant.maxPartySize}
                value={simParty}
                onChange={(e) => setSimParty(Number(e.target.value))}
                required
                className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-700">Phone</span>
              <input
                type="tel"
                value={simPhone}
                onChange={(e) => setSimPhone(e.target.value)}
                required
                className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-700">Email</span>
              <input
                type="email"
                value={simEmail}
                onChange={(e) => setSimEmail(e.target.value)}
                required
                className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              checked={simAutoConfirm}
              onChange={(e) => setSimAutoConfirm(e.target.checked)}
              className="h-4 w-4 rounded border-stone-300 text-[#0F4C5C]"
            />
            <span>Auto-confirm booking immediately</span>
          </label>

          <button
            type="submit"
            disabled={simulating}
            className="w-full rounded-md bg-[#C2410C] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#9A3412] disabled:opacity-60"
          >
            {simulating ? 'Sending…' : `Send Test ${simChannel} Booking`}
          </button>
        </form>
      </div>

      {/* Webhook Example */}
      <div className="overflow-hidden rounded-lg border border-[#E7DFD1] bg-[#0E2C34] text-teal-50">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <span className="text-xs font-medium text-amber-200">
            Partner Webhook / API Example (POST {endpointPath})
          </span>
          <button
            type="button"
            onClick={() => handleCopy(curlSnippet, 'curl')}
            className="inline-flex items-center gap-1.5 rounded bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/20"
          >
            {copied === 'curl' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied === 'curl' ? 'Copied' : 'Copy command'}
          </button>
        </div>
        <pre className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-teal-100">
          {curlSnippet}
        </pre>
      </div>
    </div>
  );
}
