import type { AppData, HistorySnapshot } from '../types';

/** 本地持久化接口：Web 端由 IndexedDB 实现，测试用内存实现。 */
export interface LocalStore {
  loadData(): Promise<{ data: AppData | null; revision: number }>;
  saveData(data: AppData, revision: number): Promise<void>;
  loadSnapshots(): Promise<HistorySnapshot[]>;
  putSnapshot(snapshot: HistorySnapshot): Promise<void>;
  deleteSnapshot(id: string): Promise<void>;
  putAttachmentBlob(id: string, blob: Blob): Promise<void>;
  getAttachmentBlob(id: string): Promise<Blob | null>;
  deleteAttachmentBlob(id: string): Promise<void>;
}

/** 内存实现，用于测试与极端环境降级。 */
export class MemoryLocalStore implements LocalStore {
  private data: AppData | null = null;
  private revision = 0;
  readonly snapshots = new Map<string, HistorySnapshot>();
  readonly blobs = new Map<string, Blob>();

  async loadData(): Promise<{ data: AppData | null; revision: number }> {
    return { data: this.data ? (structuredClone(this.data) as AppData) : null, revision: this.revision };
  }

  async saveData(data: AppData, revision: number): Promise<void> {
    this.data = structuredClone(data) as AppData;
    this.revision = revision;
  }

  async loadSnapshots(): Promise<HistorySnapshot[]> {
    return [...this.snapshots.values()].map((s) => structuredClone(s) as HistorySnapshot);
  }

  async putSnapshot(snapshot: HistorySnapshot): Promise<void> {
    this.snapshots.set(snapshot.id, structuredClone(snapshot) as HistorySnapshot);
  }

  async deleteSnapshot(id: string): Promise<void> {
    this.snapshots.delete(id);
  }

  async putAttachmentBlob(id: string, blob: Blob): Promise<void> {
    this.blobs.set(id, blob);
  }

  async getAttachmentBlob(id: string): Promise<Blob | null> {
    return this.blobs.get(id) ?? null;
  }

  async deleteAttachmentBlob(id: string): Promise<void> {
    this.blobs.delete(id);
  }
}