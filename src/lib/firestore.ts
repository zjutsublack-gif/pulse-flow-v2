import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  startAfter,
  writeBatch,
  serverTimestamp,
  type Query,
  type QuerySnapshot,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { db, handleFirestoreError, isFirestoreQuotaError, OperationType } from './firebase.ts';
import {
  deleteCachedList,
  getCachedListsForUser,
  saveCachedList,
} from './leadCache.ts';
import type {
  Campaign,
  Conversation,
  ConversationMessage,
  Lead,
  LeadList,
  OutreachLog,
  Pipeline,
  SenderAccount,
  WorkspaceSettings,
} from '../types/index.ts';

let idSeq = 0;

export function makeId(prefix = 'id'): string {
  idSeq = (idSeq + 1) % 1000000;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now()}_${idSeq}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function getMillis(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function sortByCreatedDesc<T extends { createdAt?: any }>(items: T[]): T[] {
  return [...items].sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
}

function sortByCreatedAsc<T extends { createdAt?: any }>(items: T[]): T[] {
  return [...items].sort((a, b) => getMillis(a.createdAt) - getMillis(b.createdAt));
}

function sortByUpdatedDesc<T extends { updatedAt?: any; createdAt?: any }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) =>
      (getMillis(b.updatedAt) || getMillis(b.createdAt)) -
      (getMillis(a.updatedAt) || getMillis(a.createdAt))
  );
}

// --- Users & Workspace Settings ---
export async function ensureUserAndSettings(params: {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
}): Promise<WorkspaceSettings> {
  const userRef = doc(db, 'users', params.uid);
  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: params.uid,
        email: params.email.slice(0, 256),
        displayName: (params.displayName || params.email).slice(0, 128),
        photoURL: (params.photoURL || '').slice(0, 1024),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
  }

  const settingsRef = doc(db, 'workspaceSettings', params.uid);
  let snap;
  try {
    snap = await getDoc(settingsRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `workspaceSettings/${params.uid}`);
  }

  if (snap.exists()) {
    return snap.data() as WorkspaceSettings;
  }

  const defaults: WorkspaceSettings = {
    ownerId: params.uid,
    waDailyCap: 45,
    gmailDailyCap: 50,
    delayMinSec: 45,
    delayMaxSec: 180,
    stickySenderEnabled: true,
    quietHoursEnabled: false,
    quietStartHour: 21,
    quietEndHour: 8,
    rotationStrategy: 'ROUND_ROBIN',
    customTags: [
      { name: 'High Priority', color: '#5B5CE6' },
      { name: 'Callback Requested', color: '#F59E0B' },
      { name: 'Web Redesign Pitch', color: '#EC4899' },
    ],
    autoTagRules: [
      {
        id: 'rule_no_website',
        field: 'websiteClean',
        operator: 'empty',
        value: '',
        tagName: 'No Website',
        enabled: true,
      },
      {
        id: 'rule_top_rated',
        field: 'rating',
        operator: 'gte',
        value: '4.8',
        tagName: 'Top Rated (4.8+)',
        enabled: true,
      },
    ],
  };

  try {
    await setDoc(settingsRef, {
      ...defaults,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return defaults;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `workspaceSettings/${params.uid}`);
  }
}

export async function updateWorkspaceSettings(
  uid: string,
  patch: Partial<WorkspaceSettings>
): Promise<void> {
  const ref = doc(db, 'workspaceSettings', uid);
  try {
    await updateDoc(ref, {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaceSettings/${uid}`);
  }
}

// --- Lead Lists ---
export async function listLeadLists(uid: string): Promise<LeadList[]> {
  try {
    const q = query(
      collection(db, 'leadLists'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return sortByCreatedDesc(snap.docs.map((d) => d.data() as LeadList));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'leadLists');
  }
}

// In-memory index mapping leadId -> chunkId and chunkId -> leads for zero-read updates/deletes
const leadIdToChunkId = new Map<string, string>();
const chunkDocLeadsCache = new Map<string, Lead[]>();

function indexChunkLeads(chunkId: string, leads: Lead[]) {
  chunkDocLeadsCache.set(chunkId, leads);
  for (const l of leads) {
    leadIdToChunkId.set(l.id, chunkId);
  }
}

function hydrateChunkMappings(chunkMap: Record<string, string> | undefined, leads: Lead[]) {
  if (!chunkMap) return;
  const byChunk = new Map<string, Lead[]>();
  for (const lead of leads) {
    const cid = chunkMap[lead.id];
    if (cid) {
      leadIdToChunkId.set(lead.id, cid);
      const arr = byChunk.get(cid);
      if (arr) arr.push(lead);
      else byChunk.set(cid, [lead]);
    }
  }
  for (const [cid, arr] of byChunk.entries()) {
    chunkDocLeadsCache.set(cid, arr);
  }
}

export function getListUpdatedMs(list: LeadList): number {
  return getMillis(list.updatedAt) || getMillis(list.createdAt);
}

export async function createLeadListWithLeads(params: {
  uid: string;
  listMeta: Omit<LeadList, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;
  leads: Array<Omit<Lead, 'id' | 'ownerId' | 'listId' | 'createdAt' | 'updatedAt'>>;
  onProgress?: (saved: number, total: number) => void;
  onListCreated?: (listId: string) => void;
  signal?: AbortSignal;
}): Promise<{ list: LeadList; leads: Lead[]; chunkMap: Record<string, string> }> {
  if (params.signal?.aborted) {
    throw new DOMException('Upload cancelled', 'AbortError');
  }

  const listId = makeId('list');
  const listDoc: LeadList = {
    id: listId,
    ownerId: params.uid,
    ...params.listMeta,
    name: params.listMeta.name.slice(0, 200),
    fileName: params.listMeta.fileName.slice(0, 256),
  };

  try {
    await setDoc(doc(db, 'leadLists', listId), {
      ...listDoc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    params.onListCreated?.(listId);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `leadLists/${listId}`);
  }

  if (params.signal?.aborted) {
    throw new DOMException('Upload cancelled', 'AbortError');
  }

  const prepared: Lead[] = params.leads.map((lead) => ({
    id: makeId('lead'),
    ownerId: params.uid,
    listId,
    googlePlaceId: String(lead.googlePlaceId || '').slice(0, 256),
    businessName: String(lead.businessName || 'Unnamed Business').slice(0, 300),
    keywordSource: String(lead.keywordSource || '').slice(0, 200),
    category: String(lead.category || '').slice(0, 200),
    businessStatus: String(lead.businessStatus || 'Status Unknown').slice(0, 64),
    yearsInBusiness: String(lead.yearsInBusiness || '').slice(0, 64),
    rating: Math.min(5, Math.max(0, Number.isFinite(Number(lead.rating)) ? Number(lead.rating) : 0)),
    reviewCount: Math.max(0, Math.round(Number.isFinite(Number(lead.reviewCount)) ? Number(lead.reviewCount) : 0)),
    reviewHighlight: String(lead.reviewHighlight || '').slice(0, 2000),
    serviceHighlights: String(lead.serviceHighlights || '').slice(0, 1000),
    phoneE164: String(lead.phoneE164 || '').slice(0, 40),
    emailPrimary: String(lead.emailPrimary || '').slice(0, 256),
    emailSecondary: String(lead.emailSecondary || '').slice(0, 256),
    websiteClean: String(lead.websiteClean || '').slice(0, 512),
    completeAddress: String(lead.completeAddress || '').slice(0, 512),
    city: String(lead.city || '').slice(0, 128),
    state: String(lead.state || '').slice(0, 128),
    country: String(lead.country || '').slice(0, 128),
    googleMapsUrl: String(lead.googleMapsUrl || '').slice(0, 1024),
    pipelineState: lead.pipelineState || 'NEW_LEAD',
    tags: (lead.tags || []).filter((t): t is string => typeof t === 'string').slice(0, 20),
    doNotContact: Boolean(lead.doNotContact),
    previouslyContacted: Boolean(lead.previouslyContacted),
    stickyWhatsappAccountId: String(lead.stickyWhatsappAccountId || '').slice(0, 128),
    stickyGmailAccountId: String(lead.stickyGmailAccountId || '').slice(0, 128),
    dealValue: Math.max(0, Number.isFinite(Number(lead.dealValue)) ? Number(lead.dealValue) : 0),
    notes: String(lead.notes || '').slice(0, 4000),
  }));

  const MAX_LEADS_PER_CHUNK = 100;
  const MAX_BYTES_PER_CHUNK = 320_000;
  const chunkDocs: Array<{ id: string; chunkIndex: number; leads: Lead[] }> = [];
  let currentLeads: Lead[] = [];
  let currentBytes = 0;

  for (const item of prepared) {
    const estBytes = JSON.stringify(item).length + 8;
    if (
      currentLeads.length >= MAX_LEADS_PER_CHUNK ||
      (currentLeads.length > 0 && currentBytes + estBytes > MAX_BYTES_PER_CHUNK)
    ) {
      const idx = chunkDocs.length;
      chunkDocs.push({
        id: `${listId}_c_${String(idx).padStart(5, '0')}`,
        chunkIndex: idx,
        leads: currentLeads,
      });
      currentLeads = [];
      currentBytes = 0;
    }
    currentLeads.push(item);
    currentBytes += estBytes;
  }
  if (currentLeads.length > 0) {
    const idx = chunkDocs.length;
    chunkDocs.push({
      id: `${listId}_c_${String(idx).padStart(5, '0')}`,
      chunkIndex: idx,
      leads: currentLeads,
    });
  }

  // Group chunkDocs into batches of 20 chunk docs (~1MB per WriteBatch)
  const CHUNKS_PER_BATCH = 20;
  const batches: Array<typeof chunkDocs> = [];
  for (let i = 0; i < chunkDocs.length; i += CHUNKS_PER_BATCH) {
    batches.push(chunkDocs.slice(i, i + CHUNKS_PER_BATCH));
  }

  let nextIdx = 0;
  let saved = 0;
  const CONCURRENCY = 2;
  const workerCount = Math.min(CONCURRENCY, batches.length);

  const commitBatchWithRetry = async (batchItems: typeof chunkDocs) => {
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (params.signal?.aborted) {
        throw new DOMException('Upload cancelled', 'AbortError');
      }
      const batch = writeBatch(db);
      for (const ch of batchItems) {
        batch.set(doc(db, 'leadChunks', ch.id), {
          id: ch.id,
          ownerId: params.uid,
          listId,
          chunkIndex: ch.chunkIndex,
          count: ch.leads.length,
          leads: ch.leads,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        for (const ch of batchItems) {
          indexChunkLeads(ch.id, ch.leads);
        }
        return;
      } catch (err: any) {
        if (params.signal?.aborted) {
          throw new DOMException('Upload cancelled', 'AbortError');
        }
        const msg = String(err?.message || err || '').toLowerCase();
        if (isFirestoreQuotaError(err) || msg.includes('permission') || attempt === maxAttempts) {
          handleFirestoreError(err, OperationType.WRITE, 'leadChunks');
        }
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  };

  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIdx < batches.length) {
      if (params.signal?.aborted) {
        throw new DOMException('Upload cancelled', 'AbortError');
      }
      const batchIdx = nextIdx++;
      const batchItems = batches[batchIdx];
      await commitBatchWithRetry(batchItems);
      const countInBatch = batchItems.reduce((sum, ch) => sum + ch.leads.length, 0);
      saved += countInBatch;
      params.onProgress?.(saved, prepared.length);
    }
  });

  await Promise.all(workers);

  const chunkMap: Record<string, string> = {};
  for (const ch of chunkDocs) {
    for (const l of ch.leads) {
      chunkMap[l.id] = ch.id;
    }
  }

  return {
    list: listDoc,
    leads: prepared,
    chunkMap,
  };
}

export async function deleteLeadListAndLeads(uid: string, listId: string): Promise<void> {
  try {
    // 1. Delete chunked lead pages first (fast, ~100x fewer deletes)
    let hasMoreChunks = true;
    while (hasMoreChunks) {
      const cq = query(
        collection(db, 'leadChunks'),
        where('ownerId', '==', uid),
        where('listId', '==', listId),
        limit(500)
      );
      const cSnap = await getDocs(cq);
      if (cSnap.empty) {
        hasMoreChunks = false;
        break;
      }
      const batch = writeBatch(db);
      cSnap.docs.forEach((d) => {
        chunkDocLeadsCache.delete(d.id);
        batch.delete(d.ref);
      });
      await batch.commit();
      if (cSnap.size < 500) hasMoreChunks = false;
    }

    // 2. Clean up any legacy individual /leads docs if present
    let hasMoreLegacy = true;
    while (hasMoreLegacy) {
      const q = query(
        collection(db, 'leads'),
        where('ownerId', '==', uid),
        where('listId', '==', listId),
        limit(1500)
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        hasMoreLegacy = false;
        break;
      }
      const batchPromises: Promise<void>[] = [];
      for (let i = 0; i < snap.docs.length; i += 500) {
        const slice = snap.docs.slice(i, i + 500);
        const batch = writeBatch(db);
        slice.forEach((d) => batch.delete(d.ref));
        batchPromises.push(batch.commit());
      }
      await Promise.all(batchPromises);
      if (snap.size < 1500) hasMoreLegacy = false;
    }

    await deleteDoc(doc(db, 'leadLists', listId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `leadLists/${listId}`);
  }
}

export async function deleteLeadsBatch(params: {
  listId: string;
  leadIds: string[];
  nextEligibleCount?: number;
}): Promise<void> {
  if (params.leadIds.length === 0) return;
  try {
    const chunkDeletes = new Map<string, Set<string>>();
    const legacyIds: string[] = [];

    for (const id of params.leadIds) {
      const chunkId = leadIdToChunkId.get(id);
      if (chunkId) {
        if (!chunkDeletes.has(chunkId)) chunkDeletes.set(chunkId, new Set());
        chunkDeletes.get(chunkId)!.add(id);
      } else {
        legacyIds.push(id);
      }
    }

    // Update affected leadChunks
    for (const [chunkId, idSet] of chunkDeletes.entries()) {
      let existingLeads = chunkDocLeadsCache.get(chunkId);
      if (!existingLeads) {
        const snap = await getDoc(doc(db, 'leadChunks', chunkId));
        if (snap.exists()) {
          existingLeads = (snap.data().leads || []) as Lead[];
        }
      }
      if (existingLeads) {
        const remaining = existingLeads.filter((l) => !idSet.has(l.id));
        idSet.forEach((id) => leadIdToChunkId.delete(id));
        if (remaining.length === 0) {
          chunkDocLeadsCache.delete(chunkId);
          await deleteDoc(doc(db, 'leadChunks', chunkId));
        } else {
          indexChunkLeads(chunkId, remaining);
          await updateDoc(doc(db, 'leadChunks', chunkId), {
            leads: remaining,
            count: remaining.length,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    // Delete any legacy /leads docs
    if (legacyIds.length > 0) {
      const batchPromises: Promise<void>[] = [];
      for (let i = 0; i < legacyIds.length; i += 500) {
        const slice = legacyIds.slice(i, i + 500);
        const batch = writeBatch(db);
        slice.forEach((leadId) => batch.delete(doc(db, 'leads', leadId)));
        batchPromises.push(batch.commit());
      }
      await Promise.all(batchPromises);
    }

    if (typeof params.nextEligibleCount === 'number') {
      await updateDoc(doc(db, 'leadLists', params.listId), {
        eligibleCount: Math.max(0, params.nextEligibleCount),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'leads');
  }
}

// --- Leads (Paginated 500 per page per list) ---
export const LEADS_PAGE_SIZE = 500;

export async function fetchLeadsByListPage(params: {
  uid: string;
  listId: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<{
  leads: Lead[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const size = params.pageSize ?? LEADS_PAGE_SIZE;
  try {
    // Prefer quota-efficient leadChunks (5 chunks x 100 leads = 500 leads in 5 reads)
    const chunksLimit = Math.max(1, Math.ceil(size / 100));
    const chunkConstraints = [
      where('ownerId', '==', params.uid),
      where('listId', '==', params.listId),
      ...(params.cursor ? [startAfter(params.cursor)] : []),
      limit(chunksLimit),
    ];
    const chunkQ = query(collection(db, 'leadChunks'), ...chunkConstraints);
    const chunkSnap = await getDocs(chunkQ);

    if (!chunkSnap.empty) {
      const leads: Lead[] = [];
      for (const d of chunkSnap.docs) {
        const chunkLeads = (d.data().leads || []) as Lead[];
        indexChunkLeads(d.id, chunkLeads);
        leads.push(...chunkLeads);
      }
      return {
        leads,
        lastDoc: chunkSnap.docs[chunkSnap.docs.length - 1],
        hasMore: chunkSnap.docs.length === chunksLimit,
      };
    }

    // Fallback to legacy /leads collection for lists uploaded before chunking
    const legacyConstraints = [
      where('ownerId', '==', params.uid),
      where('listId', '==', params.listId),
      ...(params.cursor ? [startAfter(params.cursor)] : []),
      limit(size),
    ];
    const q = query(collection(db, 'leads'), ...legacyConstraints);
    const snap = await getDocs(q);
    return {
      leads: snap.docs.map((d) => d.data() as Lead),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === size,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'leads');
  }
}

export async function fetchWorkspaceLeadsSample(uid: string, maxCount = 500): Promise<Lead[]> {
  try {
    const chunkCountNeeded = Math.max(1, Math.ceil(maxCount / 100));
    const chunkQ = query(
      collection(db, 'leadChunks'),
      where('ownerId', '==', uid),
      limit(chunkCountNeeded)
    );
    const chunkSnap = await getDocs(chunkQ);
    if (!chunkSnap.empty) {
      const all: Lead[] = [];
      for (const d of chunkSnap.docs) {
        const chunkLeads = (d.data().leads || []) as Lead[];
        indexChunkLeads(d.id, chunkLeads);
        all.push(...chunkLeads);
      }
      return all.slice(0, maxCount);
    }

    // Fallback to legacy /leads collection
    const q = query(
      collection(db, 'leads'),
      where('ownerId', '==', uid),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return sortByUpdatedDesc(snap.docs.map((d) => d.data() as Lead));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'leads');
  }
}

export async function fetchAllWorkspaceLeads(params: {
  uid: string;
  lists: LeadList[];
  onProgress?: (leadsSoFar: Lead[], loadedCount: number, totalExpected: number) => void;
}): Promise<{ leads: Lead[]; quotaHit: boolean }> {
  const { uid, lists, onProgress } = params;
  const totalExpected = lists.reduce((sum, l) => sum + (l.eligibleCount || 0), 0);

  if (lists.length === 0) {
    return { leads: [], quotaHit: false };
  }

  const cachedByList = await getCachedListsForUser(uid);
  const validListIds = new Set(lists.map((l) => l.id));

  // Prune deleted lists from cache
  for (const cachedListId of cachedByList.keys()) {
    if (!validListIds.has(cachedListId)) {
      void deleteCachedList(uid, cachedListId);
    }
  }

  const leadsByList = new Map<string, Lead[]>();
  const chunkMapByList = new Map<string, Record<string, string>>();
  const uncachedListIds = new Set<string>();

  for (const list of lists) {
    const cached = cachedByList.get(list.id);
    const listUpdatedMs = getListUpdatedMs(list);
    const isCacheValid =
      cached &&
      cached.eligibleCount === list.eligibleCount &&
      (list.eligibleCount === 0 || cached.leads.length === list.eligibleCount) &&
      (listUpdatedMs === 0 || cached.updatedAtMs >= listUpdatedMs);

    if (isCacheValid && cached) {
      leadsByList.set(list.id, cached.leads);
      if (cached.chunkMap) {
        chunkMapByList.set(list.id, cached.chunkMap);
        hydrateChunkMappings(cached.chunkMap, cached.leads);
      }
    } else if ((list.eligibleCount || 0) > 0) {
      uncachedListIds.add(list.id);
    } else {
      leadsByList.set(list.id, []);
    }
  }

  const combineOrdered = (): Lead[] => {
    const out: Lead[] = [];
    for (const list of lists) {
      const arr = leadsByList.get(list.id);
      if (arr && arr.length > 0) out.push(...arr);
    }
    return out;
  };

  if (uncachedListIds.size === 0) {
    const all = combineOrdered();
    onProgress?.(all, all.length, totalExpected);
    return { leads: all, quotaHit: false };
  }

  // Emit cached leads immediately before network fetch
  const initialCombined = combineOrdered();
  if (initialCombined.length > 0) {
    onProgress?.(initialCombined, initialCombined.length, totalExpected);
  }

  let quotaHit = false;
  const fetchedLists = new Map<string, Lead[]>();
  const fetchedChunkMaps = new Map<string, Record<string, string>>();
  const chunkedListIds = new Set<string>();

  // 1. Load all chunked lists efficiently (100 leads per doc read, single where clause -> zero composite index)
  try {
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    let hasMoreChunks = true;
    while (hasMoreChunks) {
      const cq: Query<DocumentData> = cursor
        ? query(
            collection(db, 'leadChunks'),
            where('ownerId', '==', uid),
            startAfter(cursor),
            limit(100)
          )
        : query(
            collection(db, 'leadChunks'),
            where('ownerId', '==', uid),
            limit(100)
          );
      const cSnap: QuerySnapshot<DocumentData> = await getDocs(cq);
      if (cSnap.empty) {
        hasMoreChunks = false;
        break;
      }

      for (const d of cSnap.docs) {
        const data = d.data();
        const listId = String(data.listId || '');
        if (!uncachedListIds.has(listId)) continue;
        chunkedListIds.add(listId);
        const chunkLeads = (data.leads || []) as Lead[];
        indexChunkLeads(d.id, chunkLeads);

        const existing = fetchedLists.get(listId) || [];
        existing.push(...chunkLeads);
        fetchedLists.set(listId, existing);

        const cmap = fetchedChunkMaps.get(listId) || {};
        for (const l of chunkLeads) cmap[l.id] = d.id;
        fetchedChunkMaps.set(listId, cmap);

        leadsByList.set(listId, existing);
      }

      const combinedNow = combineOrdered();
      onProgress?.(combinedNow, combinedNow.length, totalExpected);

      if (cSnap.docs.length < 100) {
        hasMoreChunks = false;
      } else {
        cursor = cSnap.docs[cSnap.docs.length - 1];
      }
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      quotaHit = true;
    } else {
      handleFirestoreError(err, OperationType.LIST, 'leadChunks');
    }
  }

  // Save any complete chunked lists to IndexedDB
  for (const listId of chunkedListIds) {
    const listObj = lists.find((l) => l.id === listId);
    const listLeads = fetchedLists.get(listId) || [];
    if (listObj && (!quotaHit || listLeads.length >= listObj.eligibleCount)) {
      void saveCachedList({
        uid,
        listId,
        eligibleCount: listObj.eligibleCount,
        updatedAtMs: getListUpdatedMs(listObj) || Date.now(),
        leads: listLeads,
        chunkMap: fetchedChunkMaps.get(listId),
      });
    }
  }

  // Determine which uncached lists still need legacy /leads fetch
  const remainingLegacyListIds = new Set<string>();
  for (const listId of uncachedListIds) {
    if (!chunkedListIds.has(listId)) {
      remainingLegacyListIds.add(listId);
    }
  }

  // 2. Load legacy individual /leads docs if needed (single where clause -> zero composite index)
  if (remainingLegacyListIds.size > 0 && !quotaHit) {
    try {
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      let hasMoreLegacy = true;
      const legacyBatchSize = 1000;

      while (hasMoreLegacy) {
        const lq: Query<DocumentData> = cursor
          ? query(
              collection(db, 'leads'),
              where('ownerId', '==', uid),
              startAfter(cursor),
              limit(legacyBatchSize)
            )
          : query(
              collection(db, 'leads'),
              where('ownerId', '==', uid),
              limit(legacyBatchSize)
            );
        const snap: QuerySnapshot<DocumentData> = await getDocs(lq);
        if (snap.empty) {
          hasMoreLegacy = false;
          break;
        }

        for (const d of snap.docs) {
          const lead = d.data() as Lead;
          if (!remainingLegacyListIds.has(lead.listId)) continue;
          const existing = fetchedLists.get(lead.listId) || [];
          existing.push(lead);
          fetchedLists.set(lead.listId, existing);
          leadsByList.set(lead.listId, existing);
        }

        const combinedNow = combineOrdered();
        onProgress?.(combinedNow, combinedNow.length, totalExpected);

        // Check if we already satisfied all expected legacy leads
        const allSatisfied = Array.from(remainingLegacyListIds).every((lid) => {
          const target = lists.find((l) => l.id === lid);
          const got = fetchedLists.get(lid)?.length || 0;
          return target ? got >= target.eligibleCount : true;
        });

        if (snap.docs.length < legacyBatchSize || (allSatisfied && remainingLegacyListIds.size === lists.filter((l) => !chunkedListIds.has(l.id) && (l.eligibleCount || 0) > 0).length)) {
          hasMoreLegacy = false;
        } else {
          cursor = snap.docs[snap.docs.length - 1];
        }
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        quotaHit = true;
      } else {
        handleFirestoreError(err, OperationType.LIST, 'leads');
      }
    }

    // Persist completed legacy lists to IndexedDB so future reloads cost 0 lead reads
    for (const listId of remainingLegacyListIds) {
      const listObj = lists.find((l) => l.id === listId);
      const listLeads = fetchedLists.get(listId) || [];
      if (listObj && listLeads.length > 0 && (!quotaHit || listLeads.length >= listObj.eligibleCount)) {
        void saveCachedList({
          uid,
          listId,
          eligibleCount: listObj.eligibleCount,
          updatedAtMs: getListUpdatedMs(listObj) || Date.now(),
          leads: listLeads,
        });
      }
    }
  }

  return { leads: combineOrdered(), quotaHit };
}

export async function updateLeadFields(
  leadId: string,
  patch: Partial<
    Pick<
      Lead,
      | 'pipelineState'
      | 'tags'
      | 'doNotContact'
      | 'previouslyContacted'
      | 'stickyWhatsappAccountId'
      | 'stickyGmailAccountId'
      | 'dealValue'
      | 'notes'
    >
  >
): Promise<void> {
  try {
    const chunkId = leadIdToChunkId.get(leadId);
    if (chunkId) {
      let existingLeads = chunkDocLeadsCache.get(chunkId);
      if (!existingLeads) {
        const snap = await getDoc(doc(db, 'leadChunks', chunkId));
        if (snap.exists()) {
          existingLeads = (snap.data().leads || []) as Lead[];
        }
      }
      if (existingLeads) {
        const sanitizedPatch = {
          ...patch,
          ...(patch.tags ? { tags: patch.tags.slice(0, 20) } : {}),
        };
        const nextLeads = existingLeads.map((l) =>
          l.id === leadId ? { ...l, ...sanitizedPatch } : l
        );
        indexChunkLeads(chunkId, nextLeads);
        await updateDoc(doc(db, 'leadChunks', chunkId), {
          leads: nextLeads,
          count: nextLeads.length,
          updatedAt: serverTimestamp(),
        });
        return;
      }
    }

    await updateDoc(doc(db, 'leads', leadId), {
      ...patch,
      ...(patch.tags ? { tags: patch.tags.slice(0, 20) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leads/${leadId}`);
  }
}

// --- Sender Accounts (WhatsApp + Gmail persisted in Firestore) ---
export async function listSenderAccounts(uid: string): Promise<SenderAccount[]> {
  try {
    const q = query(
      collection(db, 'senderAccounts'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return sortByCreatedDesc(snap.docs.map((d) => d.data() as SenderAccount));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'senderAccounts');
  }
}

export async function createSenderAccount(
  uid: string,
  input: Omit<SenderAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<SenderAccount> {
  const id = makeId('acct');
  const account: SenderAccount = {
    id,
    ownerId: uid,
    ...input,
  };
  try {
    await setDoc(doc(db, 'senderAccounts', id), {
      ...account,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return account;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `senderAccounts/${id}`);
  }
}

export async function updateSenderAccount(
  accountId: string,
  patch: Partial<
    Pick<
      SenderAccount,
      | 'identifier'
      | 'displayName'
      | 'photoUrl'
      | 'status'
      | 'dailyLimit'
      | 'sentToday'
      | 'warmupEnabled'
      | 'warmupDay'
      | 'isActive'
      | 'sessionId'
      | 'lastSentAt'
    >
  >
): Promise<void> {
  try {
    await updateDoc(doc(db, 'senderAccounts', accountId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `senderAccounts/${accountId}`);
  }
}

export async function deleteSenderAccount(accountId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'senderAccounts', accountId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `senderAccounts/${accountId}`);
  }
}

// --- Campaigns ---
export async function listCampaigns(uid: string): Promise<Campaign[]> {
  try {
    const q = query(
      collection(db, 'campaigns'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return sortByCreatedDesc(snap.docs.map((d) => d.data() as Campaign));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'campaigns');
  }
}

export async function createCampaign(
  uid: string,
  input: Omit<Campaign, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Campaign> {
  const id = makeId('camp');
  const docData: Campaign = {
    id,
    ownerId: uid,
    ...input,
    selectedAccountIds: input.selectedAccountIds.slice(0, 50),
  };
  try {
    await setDoc(doc(db, 'campaigns', id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `campaigns/${id}`);
  }
}

export async function updateCampaign(
  campaignId: string,
  patch: Partial<Pick<Campaign, 'status' | 'sentCount' | 'replyCount' | 'interestedCount'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'campaigns', campaignId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `campaigns/${campaignId}`);
  }
}

// --- Automations / Make.com Pipelines ---
export async function listPipelines(uid: string): Promise<Pipeline[]> {
  try {
    const q = query(
      collection(db, 'pipelines'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return sortByCreatedDesc(snap.docs.map((d) => d.data() as Pipeline));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pipelines');
  }
}

export async function createPipeline(
  uid: string,
  input: Omit<Pipeline, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Pipeline> {
  const id = makeId('pipe');
  const docData: Pipeline = {
    id,
    ownerId: uid,
    ...input,
  };
  try {
    await setDoc(doc(db, 'pipelines', id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `pipelines/${id}`);
  }
}

export async function updatePipeline(
  pipelineId: string,
  patch: Partial<Omit<Pipeline, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'pipelines', pipelineId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pipelines/${pipelineId}`);
  }
}

export async function deletePipeline(pipelineId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pipelines', pipelineId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pipelines/${pipelineId}`);
  }
}

// --- Permanent OutreachLog Exclusion Ledger ---
export async function listOutreachLogs(uid: string, maxRows = 5000): Promise<OutreachLog[]> {
  try {
    const q = query(
      collection(db, 'outreachLogs'),
      where('ownerId', '==', uid),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    return sortByCreatedDesc(snap.docs.map((d) => d.data() as OutreachLog));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'outreachLogs');
  }
}

export async function createOutreachLog(
  uid: string,
  input: Omit<OutreachLog, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<OutreachLog> {
  const id = makeId('log');
  const log: OutreachLog = {
    id,
    ownerId: uid,
    ...input,
  };
  try {
    await setDoc(doc(db, 'outreachLogs', id), {
      ...log,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return log;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `outreachLogs/${id}`);
  }
}

// --- Unified Inbox Conversations & Messages ---
export async function listConversations(uid: string): Promise<Conversation[]> {
  try {
    const q = query(
      collection(db, 'conversations'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    return sortByUpdatedDesc(snap.docs.map((d) => d.data() as Conversation));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations');
  }
}

export async function upsertConversation(
  uid: string,
  convId: string,
  data: Omit<Conversation, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  isExisting: boolean
): Promise<Conversation> {
  const full: Conversation = {
    id: convId,
    ownerId: uid,
    ...data,
  };
  try {
    if (isExisting) {
      await updateDoc(doc(db, 'conversations', convId), {
        lastMessagePreview: data.lastMessagePreview.slice(0, 500),
        unreadCount: data.unreadCount,
        pipelineState: data.pipelineState,
        leadTags: data.leadTags.slice(0, 20),
        threadId: data.threadId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'conversations', convId), {
        ...full,
        lastMessagePreview: full.lastMessagePreview.slice(0, 500),
        leadTags: full.leadTags.slice(0, 20),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return full;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function listConversationMessages(
  uid: string,
  convId: string
): Promise<ConversationMessage[]> {
  try {
    const q = query(
      collection(db, 'conversations', convId, 'messages'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return sortByCreatedAsc(snap.docs.map((d) => d.data() as ConversationMessage));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${convId}/messages`);
  }
}

export async function addConversationMessage(
  uid: string,
  convId: string,
  input: Omit<ConversationMessage, 'id' | 'ownerId' | 'conversationId' | 'createdAt' | 'updatedAt'>
): Promise<ConversationMessage> {
  const id = makeId('msg');
  const msg: ConversationMessage = {
    id,
    ownerId: uid,
    conversationId: convId,
    ...input,
  };
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', id), {
      ...msg,
      body: msg.body.slice(0, 16000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return msg;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}/messages/${id}`);
  }
}
