import { applyDraft as applyDraftToData, type ApplyDraftResult } from './drafts';
import { createId } from './id';
import type { LocalStore } from './storage/local-store';
import {
  applyPeopleImport,
  type ApplyPeopleImportResult,
  type PeopleImportMode,
  type PeopleImportRow,
} from './transfer';
import { createEmptyData, type AppData, type AttachmentMeta, type Draft, type HistorySnapshot } from './types';

export const MAX_HISTORY_SNAPSHOTS = 30;

export interface WorkspaceSnapshot {
  data: AppData;
  revision: number;
  snapshots: HistorySnapshot[];
}

type Listener = () => void;

/**
 * 工作区：持有当前数据与修订号，统一负责变更留痕（历史快照）、持久化与订阅通知。
 * 数据对象按不可变方式更新，便于 React 的 useSyncExternalStore 直接使用。
 */
export class Workspace {
  private readonly store: LocalStore;
  private state: WorkspaceSnapshot;
  private readonly listeners = new Set<Listener>();

  private constructor(store: LocalStore, state: WorkspaceSnapshot) {
    this.store = store;
    this.state = state;
  }

  static async load(store: LocalStore): Promise<Workspace> {
    const { data, revision } = await store.loadData();
    const snapshots = (await store.loadSnapshots()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return new Workspace(store, { data: data ?? createEmptyData(), revision, snapshots });
  }

  getSnapshot = (): WorkspaceSnapshot => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private async persistChange(label: string, nextData: AppData, nextRevision: number): Promise<void> {
    const prev = this.state.data;
    const snapshot: HistorySnapshot = {
      id: createId('snap'),
      createdAt: new Date().toISOString(),
      label,
      data: prev,
    };
    const snapshots = [...this.state.snapshots, snapshot];
    const removed: HistorySnapshot[] = [];
    while (snapshots.length > MAX_HISTORY_SNAPSHOTS) {
      const old = snapshots.shift();
      if (old) removed.push(old);
    }
    this.state = { data: nextData, revision: nextRevision, snapshots };
    await this.store.putSnapshot(snapshot);
    for (const old of removed) await this.store.deleteSnapshot(old.id);
    await this.store.saveData(nextData, nextRevision);
    this.emit();
  }

  /** 执行一次变更：自动克隆数据、记录历史快照、递增修订号并持久化。 */
  async mutate(label: string, recipe: (draft: AppData) => AppData | void): Promise<AppData> {
    const next = structuredClone(this.state.data) as AppData;
    const replaced = recipe(next);
    const finalData = replaced ?? next;
    finalData.updatedAt = new Date().toISOString();
    await this.persistChange(label, finalData, this.state.revision + 1);
    return finalData;
  }

  async applyDraft(draft: Draft, selectedItemIds: Iterable<string>): Promise<ApplyDraftResult> {
    const result = applyDraftToData(this.state.data, draft, selectedItemIds);
    if (result.applied === 0) return result;
    await this.persistChange(`AI 录入：${draft.summary}`, result.data, this.state.revision + 1);
    return result;
  }

  /** 批量修改人员状态/部门；没有实际变化时不产生快照。返回实际变更人数。 */
  async bulkUpdatePeople(
    ids: string[],
    patch: { status?: string; department?: string },
    label: string,
  ): Promise<number> {
    const idSet = new Set(ids);
    const hasChange = this.state.data.people.some((p) => {
      if (!idSet.has(p.id)) return false;
      if (patch.status !== undefined && p.status !== patch.status) return true;
      if (patch.department !== undefined && (p.department ?? '') !== patch.department) return true;
      return false;
    });
    if (!hasChange) return 0;
    let changed = 0;
    await this.mutate(label, (data) => {
      const now = new Date().toISOString();
      for (const person of data.people) {
        if (!idSet.has(person.id)) continue;
        let touched = false;
        if (patch.status !== undefined && person.status !== patch.status) {
          person.status = patch.status;
          touched = true;
        }
        if (patch.department !== undefined && (person.department ?? '') !== patch.department) {
          person.department = patch.department || undefined;
          touched = true;
        }
        if (touched) {
          person.updatedAt = now;
          changed++;
        }
      }
    });
    return changed;
  }

  /** 批量删除人员，并同步清理项目成员列表。返回删除人数。 */
  async bulkDeletePeople(ids: string[]): Promise<number> {
    const idSet = new Set(ids);
    const targets = this.state.data.people.filter((p) => idSet.has(p.id));
    if (!targets.length) return 0;
    await this.mutate(`批量删除人员：${targets.length} 人`, (data) => {
      data.people = data.people.filter((p) => !idSet.has(p.id));
      const now = new Date().toISOString();
      for (const project of data.projects) {
        if (project.memberIds.some((id) => idSet.has(id))) {
          project.memberIds = project.memberIds.filter((id) => !idSet.has(id));
          project.updatedAt = now;
        }
      }
    });
    return targets.length;
  }

  /** 应用人员导入结果（只读预览行由 transfer 模块生成）；无写入时不产生快照。 */
  async importPeople(rows: PeopleImportRow[], mode: PeopleImportMode): Promise<ApplyPeopleImportResult> {
    const result = applyPeopleImport(this.state.data, rows, mode);
    if (result.created + result.updated === 0) return result;
    await this.persistChange(
      `导入人员：新增 ${result.created}，更新 ${result.updated}`,
      result.data,
      this.state.revision + 1,
    );
    return result;
  }

  /** 只保留最近 keep 个历史快照，删除更早的快照；不影响当前数据。返回删除数量。 */
  async pruneSnapshots(keep: number): Promise<number> {
    const keepCount = Math.max(0, Math.floor(keep));
    const sorted = [...this.state.snapshots].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const removed = sorted.slice(0, Math.max(0, sorted.length - keepCount));
    if (!removed.length) return 0;
    const removedIds = new Set(removed.map((s) => s.id));
    this.state = { ...this.state, snapshots: this.state.snapshots.filter((s) => !removedIds.has(s.id)) };
    for (const snapshot of removed) await this.store.deleteSnapshot(snapshot.id);
    this.emit();
    return removed.length;
  }

  async restoreSnapshot(snapshotId: string): Promise<boolean> {
    const snapshot = this.state.snapshots.find((s) => s.id === snapshotId);
    if (!snapshot) return false;
    const next = structuredClone(snapshot.data) as AppData;
    next.updatedAt = new Date().toISOString();
    await this.persistChange(`恢复历史版本：${snapshot.label}`, next, this.state.revision + 1);
    return true;
  }

  /** 用远端同步数据整体替换本地；替换前会把当前数据存入历史快照。 */
  async replaceFromRemote(data: AppData, remoteRevision: number): Promise<void> {
    const next = structuredClone(data) as AppData;
    next.updatedAt = next.updatedAt || new Date().toISOString();
    await this.persistChange('同步前本地快照', next, remoteRevision);
  }

  async importData(data: AppData): Promise<void> {
    const next = structuredClone(data) as AppData;
    next.updatedAt = new Date().toISOString();
    await this.persistChange('导入备份', next, this.state.revision + 1);
  }

  async addAttachment(meta: AttachmentMeta, blob: Blob): Promise<void> {
    await this.store.putAttachmentBlob(meta.id, blob);
    await this.mutate(`添加资料：${meta.name}`, (data) => {
      data.attachments.push(meta);
    });
  }

  async markAttachmentParsed(id: string): Promise<void> {
    const meta = this.state.data.attachments.find((a) => a.id === id);
    if (!meta || meta.parsed) return;
    await this.mutate(`解析资料：${meta.name}`, (data) => {
      const target = data.attachments.find((a) => a.id === id);
      if (target) target.parsed = true;
    });
  }

  async removeAttachment(id: string): Promise<void> {
    const meta = this.state.data.attachments.find((a) => a.id === id);
    if (!meta) return;
    await this.mutate(`删除资料：${meta.name}`, (data) => {
      data.attachments = data.attachments.filter((a) => a.id !== id);
      for (const person of data.people) {
        person.attachmentIds = person.attachmentIds.filter((aid) => aid !== id);
      }
    });
    await this.store.deleteAttachmentBlob(id);
  }

  getAttachmentBlob(id: string): Promise<Blob | null> {
    return this.store.getAttachmentBlob(id);
  }

  putAttachmentBlob(id: string, blob: Blob): Promise<void> {
    return this.store.putAttachmentBlob(id, blob);
  }

  /** 清空人员、项目、资料（保留自定义字段定义），并删除本地附件文件。 */
  async clearAllData(): Promise<void> {
    const blobIds = this.state.data.attachments.map((a) => a.id);
    await this.mutate('清空所有数据', (data) => {
      data.people = [];
      data.projects = [];
      data.attachments = [];
    });
    for (const id of blobIds) await this.store.deleteAttachmentBlob(id);
  }
}