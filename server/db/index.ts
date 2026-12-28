import { CONFIG } from '../config.ts';
import { LocalAcidAdapter } from './localAcidAdapter.ts';
import { MongoAcidAdapter } from './mongoAdapter.ts';
import type { DataStoreAdapter } from './types.ts';

let activeAdapter: DataStoreAdapter | null = null;

export async function initializeDatabase(): Promise<DataStoreAdapter> {
  if (activeAdapter) return activeAdapter;

  if (CONFIG.MONGODB_URI) {
    try {
      const mongo = new MongoAcidAdapter(CONFIG.MONGODB_URI);
      await mongo.init();
      activeAdapter = mongo;
      console.log('[ReserveBridge DB] Connected to MongoDB Replica Set with multi-document ACID transactions.');
      return mongo;
    } catch (err) {
      console.warn(
        '[ReserveBridge DB] Could not connect to MONGODB_URI; falling back to embedded ACID WAL engine.',
        err instanceof Error ? err.message : err
      );
    }
  }

  const local = new LocalAcidAdapter();
  await local.init();
  activeAdapter = local;
  console.log('[ReserveBridge DB] Running Embedded ACID WAL Engine (set MONGODB_URI for MongoDB Atlas/Replica Set).');
  return local;
}

export function getDb(): DataStoreAdapter {
  if (!activeAdapter) {
    throw new Error('Database adapter has not been initialized yet.');
  }
  return activeAdapter;
}
