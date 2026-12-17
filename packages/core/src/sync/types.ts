import type { AppData } from '../types';

export interface SyncAdapter {
  getText(path: string): Promise<string | null>;
  putText(path: string, content: string): Promise<void>;
  delete(path: string): Promise<void>;
  getBytes(path: string): Promise<Uint8Array | null>;
  putBytes(path: string, bytes: Uint8Array): Promise<void>;
  ensureCollection(path: string): Promise<void>;
}

export const SYNC_FORMAT = 'askproject.sync';
export const SYNC_VERSION = 1;

/** 远端快照信封：记录修订号与（可选）加密后的数据载荷。 */
export interface RemoteEnvelope {
  format: typeof SYNC_FORMAT;
  version: number;
  revision: number;
  deviceId: string;
  updatedAt: string;
  encrypted: boolean;
  salt?: string;
  /** base64：明文时为 UTF-8 JSON 的 base64；加密时为密文字节的 base64 */
  payload: string;
}

export interface BlobStore {
  getAttachmentBlob(id: string): Promise<Blob | null>;
  putAttachmentBlob(id: string, blob: Blob): Promise<void>;
}

export interface SyncHost {
  getData(): AppData;
  getLocalRevision(): number;
  getLastSyncedRevision(): number;
  setLastSyncedRevision(revision: number): Promise<void>;
  applyRemote(data: AppData, revision: number): Promise<void>;
  getKey(): CryptoKey | null;
  getSalt(): string | null;
  hasLocalData(): boolean;
  readonly deviceId: string;
}

export type SyncResult =
  | { status: 'up-to-date' }
  | { status: 'pushed'; revision: number }
  | { status: 'pulled'; revision: number }
  | { status: 'conflict'; remote: RemoteEnvelope; remoteData: AppData };