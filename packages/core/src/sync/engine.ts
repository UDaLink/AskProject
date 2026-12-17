import { decryptBytes, encryptBytes } from '../storage/crypto';
import type { AppData, AttachmentMeta } from '../types';
import { decodeEnvelope, encodeEnvelope } from './envelope';
import { SyncError } from './errors';
import type { BlobStore, RemoteEnvelope, SyncAdapter, SyncHost, SyncResult } from './types';

export const SYNC_ROOT = 'askproject';
export const SNAPSHOT_FILE = `${SYNC_ROOT}/data.askproj`;
export const ATTACHMENTS_DIR = `${SYNC_ROOT}/attachments`;

export interface SyncEngineOptions {
  root?: string;
  now?: () => string;
}

/**
 * 同步引擎：基于单个快照文件 + 附件目录。
 * - 本地修订号与上次同步修订号比较，判断本地/远端是否发生变化
 * - 仅一边变化时自动推送或拉取；两边都变化时返回 conflict，由用户选择「保留本地 / 使用远端」
 */
export class SyncEngine {
  private readonly root: string;
  private readonly now: () => string;

  constructor(
    private readonly adapter: SyncAdapter,
    private readonly host: SyncHost,
    private readonly blobs: BlobStore,
    opts: SyncEngineOptions = {},
  ) {
    this.root = (opts.root ?? SYNC_ROOT).replace(/\/+$/, '');
    this.now = opts.now ?? (() => new Date().toISOString());
  }

  private get snapshotPath(): string {
    return `${this.root}/data.askproj`;
  }

  private attachmentPath(id: string): string {
    return `${this.root}/attachments/${id}`;
  }

  async fetchRemote(): Promise<RemoteEnvelope | null> {
    const text = await this.adapter.getText(this.snapshotPath);
    if (text === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new SyncError('INVALID_ENVELOPE', '远端同步文件不是有效的 JSON');
    }
    return parsed as RemoteEnvelope;
  }

  private async decode(remote: RemoteEnvelope): Promise<AppData> {
    return decodeEnvelope(remote, this.host.getKey());
  }

  async sync(): Promise<SyncResult> {
    const remote = await this.fetchRemote();
    const localRevision = this.host.getLocalRevision();
    const lastSynced = this.host.getLastSyncedRevision();

    if (!remote) {
      if (!this.host.hasLocalData()) return { status: 'up-to-date' };
      await this.push();
      return { status: 'pushed', revision: localRevision };
    }

    // 校验信封格式（在比较修订号之前）
    if (remote.format !== 'askproject.sync') throw new SyncError('INVALID_ENVELOPE', '远端文件格式不匹配');

    const localChanged = localRevision !== lastSynced;
    const remoteChanged = remote.revision !== lastSynced;

    if (!localChanged && !remoteChanged) return { status: 'up-to-date' };

    if (remoteChanged && !localChanged) {
      const data = await this.decode(remote);
      await this.applyRemote(remote, data);
      return { status: 'pulled', revision: remote.revision };
    }
    if (localChanged && !remoteChanged) {
      await this.push();
      return { status: 'pushed', revision: localRevision };
    }

    const remoteData = await this.decode(remote);
    return { status: 'conflict', remote, remoteData };
  }

  private async applyRemote(remote: RemoteEnvelope, data: AppData): Promise<void> {
    await this.host.applyRemote(data, remote.revision);
    await this.host.setLastSyncedRevision(remote.revision);
    await this.downloadMissingAttachments(remote, data);
  }

  private async push(): Promise<void> {
    const data = this.host.getData();
    const revision = this.host.getLocalRevision();
    await this.adapter.ensureCollection(this.root);
    await this.adapter.ensureCollection(`${this.root}/attachments`);
    const envelope = await encodeEnvelope({
      data,
      revision,
      deviceId: this.host.deviceId,
      key: this.host.getKey(),
      salt: this.host.getSalt(),
      now: this.now(),
    });
    await this.uploadAttachments(envelope, data);
    await this.adapter.putText(this.snapshotPath, JSON.stringify(envelope));
    await this.host.setLastSyncedRevision(revision);
  }

  private async uploadAttachments(envelope: RemoteEnvelope, data: AppData): Promise<void> {
    const key = envelope.encrypted ? this.host.getKey() : null;
    for (const meta of data.attachments) {
      const blob = await this.blobs.getAttachmentBlob(meta.id);
      if (!blob) continue;
      let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer());
      if (envelope.encrypted) {
        if (!key) throw new SyncError('NEED_PASSPHRASE', '需要加密口令才能上传附件');
        bytes = await encryptBytes(key, bytes);
      }
      await this.adapter.putBytes(this.attachmentPath(meta.id), bytes);
    }
  }

  private async downloadMissingAttachments(remote: RemoteEnvelope, data: AppData): Promise<void> {
    const key = remote.encrypted ? this.host.getKey() : null;
    for (const meta of data.attachments) {
      const existing = await this.blobs.getAttachmentBlob(meta.id);
      if (existing) continue;
      let bytes = await this.adapter.getBytes(this.attachmentPath(meta.id));
      if (!bytes) continue;
      if (remote.encrypted) {
        if (!key) throw new SyncError('NEED_PASSPHRASE', '需要加密口令才能下载附件');
        try {
          bytes = await decryptBytes(key, bytes);
        } catch {
          throw new SyncError('DECRYPT_FAILED', '附件解密失败');
        }
      }
      await this.blobs.putAttachmentBlob(meta.id, toBlob(bytes, meta));
    }
  }

  /** 冲突处理：local = 用本地数据覆盖远端；remote = 用远端数据替换本地（本地会先留快照）。 */
  async resolveConflict(remote: RemoteEnvelope, choice: 'local' | 'remote'): Promise<{ status: 'pushed' | 'pulled'; revision: number }> {
    if (choice === 'remote') {
      const data = await this.decode(remote);
      await this.applyRemote(remote, data);
      return { status: 'pulled', revision: remote.revision };
    }
    const revision = this.host.getLocalRevision();
    await this.push();
    return { status: 'pushed', revision };
  }
}

function toBlob(bytes: Uint8Array, meta: AttachmentMeta): Blob {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: meta.mime || 'application/octet-stream' });
}