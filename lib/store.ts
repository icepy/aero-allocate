import type { LedgerFile } from "./ledger/engine";

const DB_NAME = "aero-allocate";

const STORE_META = "meta";
const STORE_YEARS = "years";
const STORE_SNAPSHOTS = "snapshots";
const STORE_PROGRESS = "progress";
const STORE_NFT_SNAPSHOTS = "nft_snapshots";

type StoreSchema = {
  name: string;
  keyPath: string;
  indexes: { name: string; keyPath: string }[];
};

const SCHEMA: StoreSchema[] = [
  { name: STORE_META, keyPath: "k", indexes: [] },
  { name: STORE_YEARS, keyPath: "year", indexes: [] },
  { name: STORE_SNAPSHOTS, keyPath: "year", indexes: [] },
  { name: STORE_PROGRESS, keyPath: "id", indexes: [] },
  { name: STORE_NFT_SNAPSHOTS, keyPath: "id", indexes: [] },
];

const META_KEY = "alchemyKey";
const META_ADDRESS = "currentAddress";

export type YearStatus = "syncing" | "ready" | "stale" | "failed";

export type YearRecord = {
  year: number;
  status: YearStatus | string;
  generatedAt?: string;
  totalUsdc?: number;
};

export type SnapshotRecord = {
  year: number;
  data: LedgerFile;
};

export type SnapshotVersion = {
  year: number;
  version: number | null;
};

export type ProgressRecord = {
  id: string;
  payload: unknown;
};

export type NftSnapshotRecord = {
  id: string;
  year: number;
  tokenId: string;
  generatedAt: string;
  totalUsdc: number;
  yearApr: number | null;
  version: number;
  data: LedgerFile;
};

type MetaRecord = {
  k: string;
  v: string;
};

function isBrowser() {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function normalizeAddress(addr: string): string {
  return addr.trim().toLowerCase();
}

let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase, tx: IDBTransaction) {
  for (const s of SCHEMA) {
    let store: IDBObjectStore;
    if (db.objectStoreNames.contains(s.name)) {
      const existing = tx.objectStore(s.name);
      if (existing.keyPath === s.keyPath) {
        store = existing;
      } else {
        db.deleteObjectStore(s.name);
        store = db.createObjectStore(s.name, { keyPath: s.keyPath });
      }
    } else {
      store = db.createObjectStore(s.name, { keyPath: s.keyPath });
    }
    for (const ix of s.indexes) {
      if (!store.indexNames.contains(ix.name)) {
        store.createIndex(ix.name, ix.keyPath);
      }
    }
  }
}

async function openFresh(): Promise<IDBDatabase> {
  const first = await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB_NAME);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const need = SCHEMA.some((s) => {
    if (!first.objectStoreNames.contains(s.name)) return true;
    try {
      return first.transaction(s.name).objectStore(s.name).keyPath !== s.keyPath;
    } catch {
      return true;
    }
  });
  if (!need) {
    first.onversionchange = () => {
      first.close();
      dbPromise = null;
    };
    return first;
  }
  const next = first.version + 1;
  first.close();
  return await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB_NAME, next);
    r.onupgradeneeded = () => upgrade(r.result, r.transaction!);
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      res(db);
    };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("another tab is holding the database, close it and retry"));
  });
}

export async function openDb(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    throw new Error("IndexedDB is not available");
  }
  if (dbPromise) return dbPromise;
  dbPromise = openFresh().catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB error"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function getMeta(k: string): Promise<string | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_META, "readonly");
    const row = await requestToPromise(
      tx.objectStore(STORE_META).get(k) as IDBRequest<MetaRecord | undefined>,
    );
    return row && typeof row.v === "string" ? row.v : null;
  } catch {
    return null;
  }
}

async function setMeta(k: string, v: string): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readwrite");
  tx.objectStore(STORE_META).put({ k, v } satisfies MetaRecord);
  await txDone(tx);
}

async function deleteMeta(k: string): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readwrite");
  tx.objectStore(STORE_META).delete(k);
  await txDone(tx);
}

export async function getKey(): Promise<string | null> {
  const value = await getMeta(META_KEY);
  return value && value.trim() ? value.trim() : null;
}

export async function setKey(k: string): Promise<void> {
  const trimmed = k.trim();
  if (!trimmed) {
    await clearKey();
    return;
  }
  await setMeta(META_KEY, trimmed);
}

export async function clearKey(): Promise<void> {
  await deleteMeta(META_KEY);
}

export async function getAddress(): Promise<string | null> {
  const value = await getMeta(META_ADDRESS);
  if (!value) return null;
  const normalized = normalizeAddress(value);
  return normalized || null;
}

export async function setAddress(addr: string): Promise<void> {
  const normalized = normalizeAddress(addr);
  if (!normalized) return;
  await setMeta(META_ADDRESS, normalized);
}

export async function listYears(): Promise<YearRecord[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_YEARS, "readonly");
    const rows = await requestToPromise(
      tx.objectStore(STORE_YEARS).getAll() as IDBRequest<YearRecord[]>,
    );
    return rows
      .filter((row) => typeof row?.year === "number")
      .map((row) => ({
        year: row.year,
        status: typeof row.status === "string" ? row.status : "",
        ...(typeof row.generatedAt === "string"
          ? { generatedAt: row.generatedAt }
          : {}),
        ...(typeof row.totalUsdc === "number"
          ? { totalUsdc: row.totalUsdc }
          : {}),
      }))
      .sort((a, b) => b.year - a.year);
  } catch {
    return [];
  }
}

export async function putYear(record: YearRecord): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_YEARS, "readwrite");
  tx.objectStore(STORE_YEARS).put(record);
  await txDone(tx);
}

function progressRange(year: number): IDBKeyRange {
  const prefix = `${year}|`;
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

export async function removeYear(year: number): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(
    [STORE_YEARS, STORE_SNAPSHOTS, STORE_PROGRESS],
    "readwrite",
  );
  tx.objectStore(STORE_YEARS).delete(year);
  tx.objectStore(STORE_SNAPSHOTS).delete(year);
  tx.objectStore(STORE_PROGRESS).delete(progressRange(year));
  await txDone(tx);
}

export async function getSnapshot(
  year: number,
): Promise<SnapshotRecord | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
    const row = await requestToPromise(
      tx.objectStore(STORE_SNAPSHOTS).get(year) as IDBRequest<
        SnapshotRecord | undefined
      >,
    );
    return row ?? null;
  } catch {
    return null;
  }
}

export async function putSnapshot(record: SnapshotRecord): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
  tx.objectStore(STORE_SNAPSHOTS).put(record);
  await txDone(tx);
}

export async function listSnapshotVersions(): Promise<SnapshotVersion[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
    const rows = await requestToPromise(
      tx.objectStore(STORE_SNAPSHOTS).getAll() as IDBRequest<
        SnapshotRecord[]
      >,
    );
    return rows
      .filter((row) => typeof row?.year === "number")
      .map((row) => {
        const version = (row.data as { version?: unknown } | undefined)?.version;
        return {
          year: row.year,
          version: typeof version === "number" ? version : null,
        };
      });
  } catch {
    return [];
  }
}

export async function getProgress(
  year: number,
): Promise<Record<string, unknown>> {
  if (!isBrowser()) return {};
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_PROGRESS, "readonly");
    const rows = await requestToPromise(
      tx.objectStore(STORE_PROGRESS).getAll(progressRange(year)) as IDBRequest<
        ProgressRecord[]
      >,
    );
    const prefix = `${year}|`;
    const result: Record<string, unknown> = {};
    for (const row of rows) {
      if (typeof row?.id !== "string" || !row.id.startsWith(prefix)) continue;
      result[row.id.slice(prefix.length)] = row.payload;
    }
    return result;
  } catch {
    return {};
  }
}

export async function putProgress(
  year: number,
  chain: string,
  payload: unknown,
): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_PROGRESS, "readwrite");
  tx.objectStore(STORE_PROGRESS).put({
    id: `${year}|${chain}`,
    payload,
  } satisfies ProgressRecord);
  await txDone(tx);
}

export async function clearProgress(year: number): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_PROGRESS, "readwrite");
  tx.objectStore(STORE_PROGRESS).delete(progressRange(year));
  await txDone(tx);
}

export async function resetAll(): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(
    [STORE_YEARS, STORE_SNAPSHOTS, STORE_PROGRESS],
    "readwrite",
  );
  tx.objectStore(STORE_YEARS).clear();
  tx.objectStore(STORE_SNAPSHOTS).clear();
  tx.objectStore(STORE_PROGRESS).clear();
  await txDone(tx);
}

export function nftSnapshotId(year: number, tokenId: string): string {
  return `${year}|${tokenId}`;
}

export async function listNftSnapshots(): Promise<NftSnapshotRecord[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NFT_SNAPSHOTS, "readonly");
    const rows = await requestToPromise(
      tx.objectStore(STORE_NFT_SNAPSHOTS).getAll() as IDBRequest<
        NftSnapshotRecord[]
      >,
    );
    return rows
      .filter((r) => typeof r?.id === "string" && typeof r?.tokenId === "string")
      .sort((a, b) => (b.generatedAt || "").localeCompare(a.generatedAt || ""));
  } catch {
    return [];
  }
}

export async function getNftSnapshot(
  year: number,
  tokenId: string,
): Promise<NftSnapshotRecord | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NFT_SNAPSHOTS, "readonly");
    const row = await requestToPromise(
      tx.objectStore(STORE_NFT_SNAPSHOTS).get(nftSnapshotId(year, tokenId)) as IDBRequest<
        NftSnapshotRecord | undefined
      >,
    );
    return row ?? null;
  } catch {
    return null;
  }
}

export async function putNftSnapshot(record: NftSnapshotRecord): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_NFT_SNAPSHOTS, "readwrite");
  tx.objectStore(STORE_NFT_SNAPSHOTS).put(record);
  await txDone(tx);
}

export async function removeNftSnapshot(
  year: number,
  tokenId: string,
): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const tx = db.transaction(STORE_NFT_SNAPSHOTS, "readwrite");
  tx.objectStore(STORE_NFT_SNAPSHOTS).delete(nftSnapshotId(year, tokenId));
  await txDone(tx);
}
