import crypto from 'crypto';
import { CONFIG } from '../config.ts';
import type { MenuCategory, MenuItem, StoreSnapshot } from './types.ts';

export function buildStarterMenu(restaurantId: string): MenuItem[] {
  const nowIso = new Date().toISOString();
  const items: Array<{
    name: string;
    category: MenuCategory;
    description: string;
    price: number;
    isVeg: boolean;
    prepMinutes: number;
  }> = [
    { name: 'Smoked Paneer Tikka', category: 'Starters', description: 'Charcoal-grilled cottage cheese with mint chutney', price: 380, isVeg: true, prepMinutes: 14 },
    { name: 'Galouti Kebab', category: 'Starters', description: 'Melt-in-mouth spiced lamb patties on saffron paratha', price: 540, isVeg: false, prepMinutes: 16 },
    { name: 'Crispy Lotus Stem', category: 'Starters', description: 'Tossed in honey chilli sesame glaze', price: 340, isVeg: true, prepMinutes: 10 },
    { name: 'Dal Bukhara', category: 'Mains', description: 'Slow-simmered 18-hour black lentils with cultured butter', price: 490, isVeg: true, prepMinutes: 10 },
    { name: 'Old Delhi Butter Chicken', category: 'Mains', description: 'Tandoori chicken simmered in smoky tomato makhani gravy', price: 590, isVeg: false, prepMinutes: 15 },
    { name: 'Malabar Fish Curry', category: 'Mains', description: 'Coastal sear fish in kokum and coconut milk', price: 640, isVeg: false, prepMinutes: 16 },
    { name: 'Kadhai Paneer', category: 'Mains', description: 'Roasted bell peppers and crushed coriander masala', price: 460, isVeg: true, prepMinutes: 12 },
    { name: 'Garlic Butter Naan', category: 'Breads & Rice', description: 'Hand-stretched tandoor flatbread with toasted garlic', price: 110, isVeg: true, prepMinutes: 6 },
    { name: 'Awadhi Dum Biryani', category: 'Breads & Rice', description: 'Aged basmati steamed with saffron, mint, and raita', price: 520, isVeg: true, prepMinutes: 18 },
    { name: 'Smoked Masala Chaas', category: 'Drinks', description: 'Spiced buttermilk with roasted cumin and curry leaf', price: 160, isVeg: true, prepMinutes: 4 },
    { name: 'Kesar Mango Lassi', category: 'Drinks', description: 'Alphonso mango yogurt churned with saffron strands', price: 210, isVeg: true, prepMinutes: 4 },
    { name: 'Warm Gulab Jamun', category: 'Desserts', description: 'Cardamom syrup dumplings with pistachio rabri', price: 260, isVeg: true, prepMinutes: 6 },
  ];

  return items.map((item, idx) => ({
    id: `mnu-${crypto.randomUUID().slice(0, 8)}`,
    restaurantId,
    name: item.name,
    category: item.category,
    description: item.description,
    price: item.price,
    isVeg: item.isVeg,
    isAvailable: true,
    prepMinutes: item.prepMinutes,
    sortOrder: idx,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildSlotBounds(date: string, slotTime: string, durationMinutes: number) {
  const slotStart = new Date(`${date}T${slotTime}:00.000Z`);
  const slotEnd = new Date(slotStart.getTime() + durationMinutes * 60 * 1000);
  return {
    slotStart: slotStart.toISOString(),
    slotEnd: slotEnd.toISOString(),
  };
}

export function createSeedSnapshot(): StoreSnapshot {
  const today = getTodayDateString();
  const nowIso = new Date().toISOString();
  const holdExpiry = new Date(Date.now() + 4 * 60 * 1000).toISOString();

  const restaurants = [
    {
      id: 'rest-baoli-courtyard',
      slug: 'baoli-courtyard-delhi',
      name: 'Baoli Courtyard',
      cuisine: 'Awadhi & Hearth',
      neighborhood: 'Mehrauli',
      city: 'New Delhi',
      imageUrl: '/src/assets/images/indian_courtyard_restaurant_1798465827020.jpg',
      timezone: 'Asia/Kolkata',
      slotDurationMinutes: 90,
      holdTtlSeconds: CONFIG.HOLD_TTL_SECONDS,
      maxPartySize: 8,
      cancellationWindowMinutes: 120,
      openSlots: [...CONFIG.DEFAULT_SLOTS],
      updatedAt: nowIso,
    },
    {
      id: 'rest-dakshin-verandah',
      slug: 'dakshin-verandah-bengaluru',
      name: 'Dakshin Verandah',
      cuisine: 'Coastal South Indian',
      neighborhood: 'Indiranagar',
      city: 'Bengaluru',
      imageUrl: '/src/assets/images/restaurant_bistro_interior_1798464639600.jpg',
      timezone: 'Asia/Kolkata',
      slotDurationMinutes: 90,
      holdTtlSeconds: CONFIG.HOLD_TTL_SECONDS,
      maxPartySize: 8,
      cancellationWindowMinutes: 120,
      openSlots: [...CONFIG.DEFAULT_SLOTS],
      updatedAt: nowIso,
    },
    {
      id: 'rest-saffron-ghat',
      slug: 'saffron-ghat-mumbai',
      name: 'Saffron Ghat',
      cuisine: 'Royal Mughlai & Thali',
      neighborhood: 'Kala Ghoda',
      city: 'Mumbai',
      imageUrl: '/src/assets/images/restaurant_chef_counter_1798464638372.jpg',
      timezone: 'Asia/Kolkata',
      slotDurationMinutes: 120,
      holdTtlSeconds: CONFIG.HOLD_TTL_SECONDS,
      maxPartySize: 6,
      cancellationWindowMinutes: 180,
      openSlots: ['18:00', '18:30', '20:00', '20:30', '21:00'],
      updatedAt: nowIso,
    },
  ];

  const tables = [
    // Baoli Courtyard — New Delhi
    { id: 'tbl-bc-01', restaurantId: 'rest-baoli-courtyard', code: 'J1', label: 'Jharokha Arch 1', zone: 'Window' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-02', restaurantId: 'rest-baoli-courtyard', code: 'J2', label: 'Jharokha Arch 2', zone: 'Window' as const, minCapacity: 2, capacity: 4, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-03', restaurantId: 'rest-baoli-courtyard', code: 'A1', label: 'Aangan Teak 1', zone: 'Main Dining' as const, minCapacity: 2, capacity: 4, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-04', restaurantId: 'rest-baoli-courtyard', code: 'A2', label: 'Aangan Teak 2', zone: 'Main Dining' as const, minCapacity: 2, capacity: 4, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-05', restaurantId: 'rest-baoli-courtyard', code: 'A3', label: 'Lotus Pool Table', zone: 'Main Dining' as const, minCapacity: 3, capacity: 6, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-06', restaurantId: 'rest-baoli-courtyard', code: 'T1', label: 'Tandoor Counter 1', zone: 'Counter' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-07', restaurantId: 'rest-baoli-courtyard', code: 'T2', label: 'Tandoor Counter 2', zone: 'Counter' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-bc-08', restaurantId: 'rest-baoli-courtyard', code: 'D1', label: 'Diwan Salon', zone: 'Private' as const, minCapacity: 4, capacity: 8, isActive: true, version: 1, updatedAt: nowIso },

    // Dakshin Verandah — Bengaluru
    { id: 'tbl-dv-01', restaurantId: 'rest-dakshin-verandah', code: 'V1', label: 'Verandah Two-Top', zone: 'Window' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-dv-02', restaurantId: 'rest-dakshin-verandah', code: 'V2', label: 'Garden Canopy 1', zone: 'Window' as const, minCapacity: 2, capacity: 4, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-dv-03', restaurantId: 'rest-dakshin-verandah', code: 'M1', label: 'Teak Hall Table 1', zone: 'Main Dining' as const, minCapacity: 2, capacity: 4, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-dv-04', restaurantId: 'rest-dakshin-verandah', code: 'M2', label: 'Banana Leaf Booth', zone: 'Main Dining' as const, minCapacity: 3, capacity: 6, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-dv-05', restaurantId: 'rest-dakshin-verandah', code: 'K1', label: 'Appam Bar Pair', zone: 'Counter' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-dv-06', restaurantId: 'rest-dakshin-verandah', code: 'P1', label: 'Malabar Room', zone: 'Private' as const, minCapacity: 4, capacity: 8, isActive: true, version: 1, updatedAt: nowIso },

    // Saffron Ghat — Mumbai
    { id: 'tbl-sg-01', restaurantId: 'rest-saffron-ghat', code: 'S1', label: 'Chef Pass 1–2', zone: 'Counter' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-sg-02', restaurantId: 'rest-saffron-ghat', code: 'S2', label: 'Chef Pass 3–4', zone: 'Counter' as const, minCapacity: 1, capacity: 2, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-sg-03', restaurantId: 'rest-saffron-ghat', code: 'S3', label: 'Thali Counter', zone: 'Counter' as const, minCapacity: 2, capacity: 4, isActive: true, version: 1, updatedAt: nowIso },
    { id: 'tbl-sg-04', restaurantId: 'rest-saffron-ghat', code: 'R1', label: 'Kesar Salon', zone: 'Private' as const, minCapacity: 4, capacity: 6, isActive: true, version: 1, updatedAt: nowIso },
  ];

  const b1 = buildSlotBounds(today, '19:00', 90);
  const b2 = buildSlotBounds(today, '19:00', 90);
  const b3 = buildSlotBounds(today, '19:30', 90);
  const b4 = buildSlotBounds(today, '20:00', 90);
  const b5 = buildSlotBounds(today, '18:30', 90);
  const b6 = buildSlotBounds(today, '20:00', 90);
  const b7 = buildSlotBounds(today, '20:00', 120);

  const reservations = [
    {
      id: 'res-seed-101',
      confirmationCode: 'RB-4812',
      restaurantId: 'rest-baoli-courtyard',
      tableId: 'tbl-bc-02',
      guestName: 'Ananya Iyer',
      guestEmail: 'ananya.iyer@example.in',
      guestPhone: '+91 98110 24512',
      partySize: 4,
      date: today,
      slotTime: '19:00',
      slotStart: b1.slotStart,
      slotEnd: b1.slotEnd,
      status: 'CONFIRMED' as const,
      source: 'Zomato' as const,
      notes: 'Anniversary seating under the sandstone arch.',
      idempotencyKey: 'seed-idem-101',
      holdExpiresAt: null,
      confirmedAt: nowIso,
      seatedAt: null,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0001',
      version: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'res-seed-102',
      confirmationCode: 'RB-4819',
      restaurantId: 'rest-baoli-courtyard',
      tableId: 'tbl-bc-03',
      guestName: 'Rohan Kulkarni',
      guestEmail: 'rohan.k@example.in',
      guestPhone: '+91 98204 51099',
      partySize: 3,
      date: today,
      slotTime: '19:00',
      slotStart: b2.slotStart,
      slotEnd: b2.slotEnd,
      status: 'HELD' as const,
      source: 'Website' as const,
      notes: 'Awaiting deposit confirmation.',
      idempotencyKey: 'seed-idem-102',
      holdExpiresAt: holdExpiry,
      confirmedAt: null,
      seatedAt: null,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0002',
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'res-seed-103',
      confirmationCode: 'RB-4824',
      restaurantId: 'rest-baoli-courtyard',
      tableId: 'tbl-bc-05',
      guestName: 'Meera Nair',
      guestEmail: 'meera.nair@example.in',
      guestPhone: '+91 98450 77812',
      partySize: 5,
      date: today,
      slotTime: '19:30',
      slotStart: b3.slotStart,
      slotEnd: b3.slotEnd,
      status: 'CONFIRMED' as const,
      source: 'Google Reserve' as const,
      notes: 'Jain tasting menu for two guests.',
      idempotencyKey: 'seed-idem-103',
      holdExpiresAt: null,
      confirmedAt: nowIso,
      seatedAt: null,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0003',
      version: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'res-seed-104',
      confirmationCode: 'RB-4831',
      restaurantId: 'rest-baoli-courtyard',
      tableId: 'tbl-bc-08',
      guestName: 'Vikramaditya Rao',
      guestEmail: 'vikram.rao@example.in',
      guestPhone: '+91 98188 33014',
      partySize: 7,
      date: today,
      slotTime: '20:00',
      slotStart: b4.slotStart,
      slotEnd: b4.slotEnd,
      status: 'CONFIRMED' as const,
      source: 'Phone' as const,
      notes: 'Family celebration in the Diwan Salon.',
      idempotencyKey: 'seed-idem-104',
      holdExpiresAt: null,
      confirmedAt: nowIso,
      seatedAt: null,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0004',
      version: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'res-seed-105',
      confirmationCode: 'RB-4807',
      restaurantId: 'rest-baoli-courtyard',
      tableId: 'tbl-bc-06',
      guestName: 'Kavya Menon',
      guestEmail: 'kavya.menon@example.in',
      guestPhone: '+91 99001 66421',
      partySize: 2,
      date: today,
      slotTime: '18:30',
      slotStart: b5.slotStart,
      slotEnd: b5.slotEnd,
      status: 'SEATED' as const,
      source: 'Walk-In' as const,
      notes: 'Chef pairing requested at the tandoor counter.',
      idempotencyKey: 'seed-idem-105',
      holdExpiresAt: null,
      confirmedAt: nowIso,
      seatedAt: nowIso,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0005',
      version: 3,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'res-seed-201',
      confirmationCode: 'RB-5104',
      restaurantId: 'rest-dakshin-verandah',
      tableId: 'tbl-dv-03',
      guestName: 'Aarav Sharma',
      guestEmail: 'aarav.sharma@example.in',
      guestPhone: '+91 98451 11209',
      partySize: 4,
      date: today,
      slotTime: '20:00',
      slotStart: b6.slotStart,
      slotEnd: b6.slotEnd,
      status: 'CONFIRMED' as const,
      source: 'EazyDiner' as const,
      notes: 'Prefer mild spice on coastal curry course.',
      idempotencyKey: 'seed-idem-201',
      holdExpiresAt: null,
      confirmedAt: nowIso,
      seatedAt: null,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0006',
      version: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'res-seed-301',
      confirmationCode: 'RB-6208',
      restaurantId: 'rest-saffron-ghat',
      tableId: 'tbl-sg-01',
      guestName: 'Diya Kapoor',
      guestEmail: 'diya.kapoor@example.in',
      guestPhone: '+91 98201 88450',
      partySize: 2,
      date: today,
      slotTime: '20:00',
      slotStart: b7.slotStart,
      slotEnd: b7.slotEnd,
      status: 'CONFIRMED' as const,
      source: 'WhatsApp' as const,
      notes: 'Royal tasting thali for two.',
      idempotencyKey: 'seed-idem-301',
      holdExpiresAt: null,
      confirmedAt: nowIso,
      seatedAt: null,
      completedAt: null,
      cancelledAt: null,
      txId: 'tx-seed-0007',
      version: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const slotLocks = reservations.map((r) => ({
    id: `lock-${r.id}`,
    restaurantId: r.restaurantId,
    tableId: r.tableId,
    date: r.date,
    slotTime: r.slotTime,
    reservationId: r.id,
    expiresAt: r.status === 'HELD' ? r.holdExpiresAt : null,
    createdAt: nowIso,
  }));

  const waitlist = [
    {
      id: 'wl-seed-01',
      restaurantId: 'rest-baoli-courtyard',
      guestName: 'Siddharth Joshi',
      guestEmail: 'siddharth.j@example.in',
      guestPhone: '+91 98111 49022',
      partySize: 2,
      date: today,
      preferredSlot: '19:00',
      notes: 'Flexible for Jharokha or Tandoor Counter.',
      status: 'WAITING' as const,
      priorityScore: 100,
      promotedReservationId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'wl-seed-02',
      restaurantId: 'rest-baoli-courtyard',
      guestName: 'Aditi Deshmukh',
      guestEmail: 'aditi.d@example.in',
      guestPhone: '+91 98220 71543',
      partySize: 4,
      date: today,
      preferredSlot: '19:30',
      notes: 'Regular patron.',
      status: 'WAITING' as const,
      priorityScore: 88,
      promotedReservationId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const auditLogs = [
    {
      id: 'aud-seed-01',
      txId: 'tx-seed-0001',
      attempt: 1,
      action: 'RESERVATION_CONFIRMED',
      entityType: 'Reservation' as const,
      entityId: 'res-seed-101',
      actor: 'Seed Bootstrap',
      isolationLevel: 'Snapshot Isolation (WAL)',
      beforeState: { status: 'HELD', version: 1 },
      afterState: { status: 'CONFIRMED', version: 2, tableId: 'tbl-bc-02', slotTime: '19:00' },
      metadata: { confirmationCode: 'RB-4812' },
      createdAt: nowIso,
    },
    {
      id: 'aud-seed-02',
      txId: 'tx-seed-0002',
      attempt: 1,
      action: 'SLOT_LOCK_ACQUIRED',
      entityType: 'SlotLock' as const,
      entityId: 'lock-res-seed-102',
      actor: 'Seed Bootstrap',
      isolationLevel: 'Snapshot Isolation (WAL)',
      beforeState: null,
      afterState: { tableId: 'tbl-bc-03', date: today, slotTime: '19:00' },
      metadata: { reservationId: 'res-seed-102', ttlSeconds: CONFIG.HOLD_TTL_SECONDS },
      createdAt: nowIso,
    },
  ];

  const outboxEvents = [
    {
      id: 'out-seed-01',
      txId: 'tx-seed-0001',
      eventType: 'reservation.confirmed' as const,
      aggregateType: 'Reservation' as const,
      aggregateId: 'res-seed-101',
      payload: { confirmationCode: 'RB-4812', tableId: 'tbl-bc-02', slotTime: '19:00', partySize: 4 },
      status: 'PUBLISHED' as const,
      attempts: 1,
      lastError: null,
      createdAt: nowIso,
      publishedAt: nowIso,
    },
  ];

  return {
    restaurants,
    tables,
    reservations,
    slotLocks,
    idempotencyRecords: [],
    outboxEvents,
    auditLogs,
    waitlist,
    users: [],
    apiKeys: [],
    menuItems: [],
    orders: [],
    kitchenTickets: [],
    metrics: {
      totalCommits: 7,
      totalAborts: 0,
      totalRetries: 0,
      lockContentionEvents: 0,
      lastCommitAt: nowIso,
    },
  };
}
