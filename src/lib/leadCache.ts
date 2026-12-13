import type { Lead } from '../types/index.ts';

const DB_NAME = 'pulseflow_lead_cache_v1';
const STORE_NAME = 'listLeads';
const DB_VERSION = 1;

export interface CachedListEntry {
  key: string; // `${uid}:${listId}`
  uid: string;
  listId: string;
  eligibleCount: number;
  updatedAtMs: number;
  leads: Lead[];
  chunkMap?: Record<string, string>; // leadId -> chunkId
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('byUid', 'uid', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedListsForUser(uid: string): Promise<Map<string, CachedListEntry>> {
  const result = new Map<string, CachedListEntry>();
  const db = await openCacheDb();
  if (!db) return result;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('byUid');
      const req = idx.getAll(IDBKeyRange.only(uid));
      req.onsuccess = () => {
        const rows = (req.result || []) as CachedListEntry[];
        for (const row of rows) {
          result.set(row.listId, row);
        }
        resolve(result);
      };
      req.onerror = () => resolve(result);
    } catch {
      resolve(result);
    }
  });
}

export async function saveCachedList(entry: Omit<CachedListEntry, 'key'>): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: CachedListEntry = {
        ...entry,
        key: `${entry.uid}:${entry.listId}`,
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCachedList(uid: string, listId: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(`${uid}:${listId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearCachedListsForUser(uid: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('byUid');
      const req = idx.getAllKeys(IDBKeyRange.only(uid));
      req.onsuccess = () => {
        const keys = req.result || [];
        for (const k of keys) {
          store.delete(k);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
