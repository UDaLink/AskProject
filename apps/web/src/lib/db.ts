import type { AppData, HistorySnapshot, LocalStore } from '@askproject/core';

const DB_NAME = 'askproject';
const DB_VERSION = 1;
const KV_STORE = 'kv';
const SNAPSHOT_STORE = 'snapshots';
const BLOB_STORE = 'blobs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地数据库'));
  });
  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 操作失败'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 事务失败'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务中止'));
  });
}

/** 基于 IndexedDB 的本地存储：数据、历史快照与附件文件全部保存在本机。 */
export class IndexedDbLocalStore implements LocalStore {
  async loadData(): Promise<{ data: AppData | null; revision: number }> {
    const db = await openDb();
    const tx = db.transaction(KV_STORE, 'readonly');
    const [data, meta] = await Promise.all([
      reqToPromise(tx.objectStore(KV_STORE).get('data')),
      reqToPromise(tx.objectStore(KV_STORE).get('meta')),
    ]);
    return {
      data: (data as AppData | undefined) ?? null,
      revision: (meta as { revision?: number } | undefined)?.revision ?? 0,
    };
  }

  async saveData(data: AppData, revision: number): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(KV_STORE, 'readwrite');
    tx.objectStore(KV_STORE).put(data, 'data');
    tx.objectStore(KV_STORE).put({ revision }, 'meta');
    await txDone(tx);
  }

  async loadSnapshots(): Promise<HistorySnapshot[]> {
    const db = await openDb();
    const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
    const all = await reqToPromise(tx.objectStore(SNAPSHOT_STORE).getAll() as IDBRequest<HistorySnapshot[]>);
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async putSnapshot(snapshot: HistorySnapshot): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    tx.objectStore(SNAPSHOT_STORE).put(snapshot);
    await txDone(tx);
  }

  async deleteSnapshot(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    tx.objectStore(SNAPSHOT_STORE).delete(id);
    await txDone(tx);
  }

  async putAttachmentBlob(id: string, blob: Blob): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(BLOB_STORE, 'readwrite');
    tx.objectStore(BLOB_STORE).put({ id, blob });
    await txDone(tx);
  }

  async getAttachmentBlob(id: string): Promise<Blob | null> {
    const db = await openDb();
    const tx = db.transaction(BLOB_STORE, 'readonly');
    const row = (await reqToPromise(tx.objectStore(BLOB_STORE).get(id))) as { blob?: Blob } | undefined;
    return row?.blob ?? null;
  }

  async deleteAttachmentBlob(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(BLOB_STORE, 'readwrite');
    tx.objectStore(BLOB_STORE).delete(id);
    await txDone(tx);
  }
}