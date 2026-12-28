import { Building2, LogOut, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import courtyardImg from '../assets/images/indian_courtyard_restaurant_1798465827020.jpg';
import bistroImg from '../assets/images/restaurant_bistro_interior_1798464639600.jpg';
import counterImg from '../assets/images/restaurant_chef_counter_1798464638372.jpg';
import { api, ApiClientError } from '../services/api';
import type { AuthUser, Restaurant } from '../types/domain';

type ImagePreset = 'courtyard' | 'bistro' | 'counter';

interface CreateRestaurantViewProps {
  mode: 'onboarding' | 'modal';
  ownerName: string;
  onCreated: (result: {
    restaurant: Restaurant;
    tablesCreated: number;
    sampleBookingsCreated: number;
    user: AuthUser;
    token: string;
  }) => Promise<void> | void;
  onCancel?: () => void;
  onSignOut?: () => void;
}

const PRESETS: Array<{ id: ImagePreset; label: string; image: string }> = [
  { id: 'courtyard', label: 'Courtyard', image: courtyardImg },
  { id: 'bistro', label: 'Modern Bistro', image: bistroImg },
  { id: 'counter', label: 'Chef Counter', image: counterImg },
];

export function CreateRestaurantView({
  mode,
  ownerName,
  onCreated,
  onCancel,
  onSignOut,
}: CreateRestaurantViewProps) {
  const [name, setName] = useState('');
  const [cuisine, setCuisine] = useState('Modern Indian');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [tableCount, setTableCount] = useState(6);
  const [maxPartySize, setMaxPartySize] = useState(8);
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(90);
  const [holdTtlSeconds, setHoldTtlSeconds] = useState(300);
  const [imagePreset, setImagePreset] = useState<ImagePreset>('courtyard');
  const [seedSampleBookings, setSeedSampleBookings] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.createRestaurant({
        name: name.trim(),
        cuisine: cuisine.trim(),
        neighborhood: neighborhood.trim(),
        city: city.trim(),
        tableCount,
        maxPartySize,
        slotDurationMinutes,
        holdTtlSeconds,
        imagePreset,
        seedSampleBookings,
      });
      await onCreated(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Could not add restaurant. Please check your details and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formCard = (
    <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#E7DFD1] bg-white">
      <div className="flex items-start justify-between gap-4 border-b border-[#E7DFD1] bg-[#FAF7F2] px-6 py-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#C2410C]">
            <Building2 className="h-3.5 w-3.5" />
            <span>{mode === 'onboarding' ? 'Step 2 of 2' : 'New Location'}</span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#0F4C5C]">
            Add Your Restaurant
          </h1>
          <p className="mt-1 text-xs text-stone-600">
            {mode === 'onboarding'
              ? `Welcome, ${ownerName}. Enter your restaurant details and we will set up your tables and booking desk right away.`
              : 'Add another restaurant to manage all locations under your single owner account.'}
          </p>
        </div>

        {mode === 'modal' && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md p-1.5 text-stone-500 hover:bg-stone-200/60 hover:text-stone-900"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {mode === 'onboarding' && onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D6CCBA] bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 p-6">
        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Restaurant Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Baoli Courtyard"
              required
              minLength={2}
              className="w-full rounded-md border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Cuisine</span>
            <input
              type="text"
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              placeholder="e.g. Coastal Indian"
              required
              minLength={2}
              className="w-full rounded-md border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Area / Neighborhood</span>
            <input
              type="text"
              value={neighborhood}
              onChange={(e) => setNeighborhood(e.target.value)}
              placeholder="e.g. Indiranagar"
              required
              minLength={2}
              className="w-full rounded-md border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">City</span>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Bengaluru"
              required
              minLength={2}
              className="w-full rounded-md border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Tables</span>
            <input
              type="number"
              min={2}
              max={20}
              value={tableCount}
              onChange={(e) => setTableCount(Number(e.target.value))}
              required
              className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Max Guests</span>
            <input
              type="number"
              min={2}
              max={20}
              value={maxPartySize}
              onChange={(e) => setMaxPartySize(Number(e.target.value))}
              required
              className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Slot Length</span>
            <select
              value={slotDurationMinutes}
              onChange={(e) => setSlotDurationMinutes(Number(e.target.value))}
              className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-sm tabular-nums focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            >
              <option value={60}>60 min</option>
              <option value={90}>90 min</option>
              <option value={120}>120 min</option>
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-stone-700">Hold Time</span>
            <select
              value={holdTtlSeconds}
              onChange={(e) => setHoldTtlSeconds(Number(e.target.value))}
              className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-sm tabular-nums focus:border-[#0F4C5C] focus:outline-none focus:ring-1 focus:ring-[#0F4C5C]"
            >
              <option value={120}>2 min</option>
              <option value={300}>5 min</option>
              <option value={600}>10 min</option>
              <option value={900}>15 min</option>
            </select>
          </label>
        </div>

        <div>
          <span className="mb-2 block text-xs font-medium text-stone-700">Dining Room Style</span>
          <div className="grid grid-cols-3 gap-3">
            {PRESETS.map((preset) => {
              const selected = imagePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setImagePreset(preset.id)}
                  className={`group overflow-hidden rounded-lg border text-left transition-colors ${
                    selected
                      ? 'border-[#C2410C] ring-2 ring-[#C2410C]/20'
                      : 'border-[#E7DFD1] hover:border-stone-400'
                  }`}
                >
                  <div className="aspect-[16/9] w-full overflow-hidden bg-stone-100">
                    <img
                      src={preset.image}
                      alt={preset.label}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div
                    className={`px-2.5 py-1.5 text-xs font-medium ${
                      selected ? 'bg-[#FFF7ED] text-[#9A3412]' : 'bg-white text-stone-700'
                    }`}
                  >
                    {preset.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#E7DFD1] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-stone-700">
          <input
            type="checkbox"
            checked={seedSampleBookings}
            onChange={(e) => setSeedSampleBookings(e.target.checked)}
            className="h-4 w-4 rounded border-stone-300 text-[#0F4C5C] focus:ring-[#0F4C5C]"
          />
          <span>Add a few sample bookings so I can try it right away</span>
        </label>

        <div className="flex items-center justify-end gap-3 pt-2">
          {mode === 'modal' && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 whitespace-nowrap"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-[#C2410C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] disabled:opacity-60 whitespace-nowrap"
          >
            {submitting
              ? 'Setting up restaurant…'
              : mode === 'onboarding'
                ? 'Save & Open My Desk'
                : 'Add Restaurant'}
          </button>
        </div>
      </form>
    </div>
  );

  if (mode === 'modal') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-stone-950/50 p-4">
        {formCard}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4 py-8 sm:px-6">
      {formCard}
    </div>
  );
}
