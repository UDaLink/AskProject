import { create } from 'zustand';
import {
  AIClient,
  SyncEngine,
  SyncError,
  WebDavAdapter,
  Workspace,
  base64ToBytes,
  buildDataTools,
  buildDraftFromExtraction,
  buildSystemPrompt,
  contentToText,
  createId,
  createVault,
  deriveVaultKey,
  extractFromImage,
  extractFromText,
  makeVerifier,
  peopleImportTemplate,
  runAgent,
  serializePeopleCsv,
  unlockVault,
  type AIMessage,
  type AppData,
  type ApplyPeopleImportResult,
  type AttachmentMeta,
  type ChatTurn,
  type Conversation,
  type CustomFieldDef,
  type CustomFieldType,
  type Draft,
  type ExtractionResult,
  type PeopleImportMode,
  type PeopleImportRow,
  type Person,
  type PersonInput,
  type Project,
  type ProjectAssignment,
  type RemoteEnvelope,
  type SyncHost,
  type WorkspaceSnapshot,
} from '@askproject/core';
import { IndexedDbLocalStore } from './db';
import { applyTheme, getEffectiveTheme, loadSettings, saveSettings, type AISettings, type EncryptionSettings, type Settings, type WebDavSettings } from './settings';
import { MAX_FILE_MB, isSupportedFile, mimeFromExt, getExtension, parseFile } from './parse';
import { t } from '../i18n';

export type Page = 'people' | 'projects' | 'materials' | 'settings';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'error';
}

export interface ProjectInput {
  name: string;
  description: string;
  status: string;
  memberIds: string[];
}

export interface UnlockRequest {
  salt: string | null;
  verifier: string | null;
  newDevice: boolean;
}

const CONVERSATIONS_KEY = 'askproject.conversations.v1';

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c): c is Conversation => !!c && typeof c === 'object' && Array.isArray((c as Conversation).turns));
  } catch {
    return [];
  }
}

function persistConversations(list: Conversation[]): void {
  try {
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(list.slice(0, 50)));
  } catch {
    // 忽略本地存储写入失败
  }
}

function makeClient(ai: AISettings): AIClient | null {
  if (!ai.baseUrl.trim() || !ai.model.trim()) return null;
  return new AIClient({ baseUrl: ai.baseUrl.trim(), apiKey: ai.apiKey.trim(), model: ai.model.trim() });
}

function dedupeAssignments(list: ProjectAssignment[]): ProjectAssignment[] {
  const out: ProjectAssignment[] = [];
  for (const r of list) {
    if (!r.projectId) continue;
    const prev = out.find((x) => x.projectId === r.projectId);
    if (prev) {
      if (r.role) prev.role = r.role;
    } else out.push({ projectId: r.projectId, ...(r.role ? { role: r.role } : {}) });
  }
  return out;
}

/** 让人员所属项目与项目的 memberIds 双向一致 */
function syncPersonProjects(data: AppData, person: Person): void {
  const now = new Date().toISOString();
  for (const project of data.projects) {
    const shouldBeMember = person.projectRoles.some((r) => r.projectId === project.id);
    const isMember = project.memberIds.includes(person.id);
    if (shouldBeMember && !isMember) {
      project.memberIds.push(person.id);
      project.updatedAt = now;
    } else if (!shouldBeMember && isMember) {
      project.memberIds = project.memberIds.filter((id) => id !== person.id);
      project.updatedAt = now;
    }
  }
}

function conversationMessages(turns: ChatTurn[]): AIMessage[] {
  const out: AIMessage[] = [];
  for (const turn of turns) {
    if (!turn.content || turn.error) continue;
    if (turn.role === 'user') out.push({ role: 'user', content: turn.content });
    else out.push({ role: 'assistant', content: turn.content });
  }
  return out;
}

function normalizeBackup(raw: unknown): AppData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const data = (obj.data && typeof obj.data === 'object' ? obj.data : obj) as Partial<AppData>;
  if (!Array.isArray(data.people) || !Array.isArray(data.projects)) return null;
  return {
    schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : 1,
    people: data.people,
    projects: data.projects,
    customFields: Array.isArray(data.customFields) ? data.customFields : [],
    attachments: Array.isArray(data.attachments) ? data.attachments : [],
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

let workspaceInstance: Workspace | null = null;
let unsubscribeWorkspace: (() => void) | null = null;
let abortController: AbortController | null = null;
let initializing = false;

/* ---------- 自动同步调度：修改停止 5 秒后触发，最小间隔 60 秒，失败按 30 秒 / 2 分钟 / 5 分钟退避 ---------- */
const AUTO_SYNC_DEBOUNCE_MS = 5_000;
const AUTO_SYNC_MIN_INTERVAL_MS = 60_000;
const AUTO_SYNC_RETRY_DELAYS = [30_000, 120_000, 300_000];
let autoSyncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let autoSyncRetryTimer: ReturnType<typeof setTimeout> | null = null;
let autoSyncRetryCount = 0;
let autoSyncPending = false;
let autoSyncRunning = false;
let lastAutoSyncAttemptAt = 0;
let localChangeSeq = 0;

function clearAutoSyncTimers(): void {
  if (autoSyncDebounceTimer) {
    clearTimeout(autoSyncDebounceTimer);
    autoSyncDebounceTimer = null;
  }
  if (autoSyncRetryTimer) {
    clearTimeout(autoSyncRetryTimer);
    autoSyncRetryTimer = null;
  }
}

function autoSyncEligible(settings: Settings): boolean {
  return settings.webdav.enabled && !!settings.webdav.baseUrl.trim() && settings.webdav.autoSync;
}

/** 本地数据修改后调用：防抖排队；加密未解锁或等待退避重试时只做标记，不立即同步 */
function scheduleAutoSync(): void {
  const state = useAppStore.getState();
  if (!autoSyncEligible(state.settings)) return;
  localChangeSeq++;
  if (state.settings.encryption.enabled && !state.vaultKey) {
    autoSyncPending = true;
    if (state.syncMessage !== 'locked') useAppStore.setState({ syncMessage: 'locked' });
    return;
  }
  autoSyncPending = true;
  if (autoSyncRetryTimer) return;
  autoSyncRetryCount = 0;
  if (autoSyncDebounceTimer) clearTimeout(autoSyncDebounceTimer);
  autoSyncDebounceTimer = setTimeout(() => {
    autoSyncDebounceTimer = null;
    void runAutoSync(false);
  }, AUTO_SYNC_DEBOUNCE_MS);
}

async function runAutoSync(isRetry: boolean): Promise<void> {
  if (autoSyncRunning) {
    autoSyncPending = true;
    return;
  }
  const state = useAppStore.getState();
  if (!autoSyncEligible(state.settings)) {
    autoSyncPending = false;
    return;
  }
  if (state.settings.encryption.enabled && !state.vaultKey) {
    autoSyncPending = true;
    if (state.syncMessage !== 'locked') useAppStore.setState({ syncMessage: 'locked' });
    return;
  }
  if (state.syncState === 'syncing') {
    if (autoSyncRetryTimer) clearTimeout(autoSyncRetryTimer);
    autoSyncRetryTimer = setTimeout(() => {
      autoSyncRetryTimer = null;
      void runAutoSync(isRetry);
    }, 1_000);
    return;
  }
  if (!isRetry) {
    const wait = lastAutoSyncAttemptAt + AUTO_SYNC_MIN_INTERVAL_MS - Date.now();
    if (wait > 0) {
      if (autoSyncDebounceTimer) clearTimeout(autoSyncDebounceTimer);
      autoSyncDebounceTimer = setTimeout(() => {
        autoSyncDebounceTimer = null;
        void runAutoSync(false);
      }, wait);
      return;
    }
  }
  autoSyncPending = false;
  autoSyncRunning = true;
  try {
    await state.syncNow({ silent: true, auto: true });
  } finally {
    autoSyncRunning = false;
  }
  const after = useAppStore.getState();
  if (after.syncState === 'error') {
    if (autoSyncRetryCount < AUTO_SYNC_RETRY_DELAYS.length) {
      const delay = AUTO_SYNC_RETRY_DELAYS[autoSyncRetryCount];
      autoSyncRetryCount++;
      if (autoSyncRetryTimer) clearTimeout(autoSyncRetryTimer);
      autoSyncRetryTimer = setTimeout(() => {
        autoSyncRetryTimer = null;
        autoSyncPending = true;
        void runAutoSync(true);
      }, delay);
    }
    return;
  }
  autoSyncRetryCount = 0;
  if (autoSyncPending) scheduleAutoSync();
}

/** 同步成功后更新节流时间并清理自动同步的重试/排队状态 */
function noteSyncSuccess(changedDuringSync: boolean): void {
  lastAutoSyncAttemptAt = Date.now();
  autoSyncRetryCount = 0;
  if (autoSyncRetryTimer) {
    clearTimeout(autoSyncRetryTimer);
    autoSyncRetryTimer = null;
  }
  if (!changedDuringSync) {
    autoSyncPending = false;
    if (autoSyncDebounceTimer) {
      clearTimeout(autoSyncDebounceTimer);
      autoSyncDebounceTimer = null;
    }
  } else if (!autoSyncRunning) {
    scheduleAutoSync();
  }
}
const initialWorkspaceSnapshot: WorkspaceSnapshot = {
  data: { schemaVersion: 1, people: [], projects: [], customFields: [], attachments: [], updatedAt: '' },
  revision: 0,
  snapshots: [],
};

export interface AppStore {
  ready: boolean;
  ws: WorkspaceSnapshot;
  settings: Settings;
  page: Page;

  peopleKeyword: string;
  peopleStatus: string;
  peopleDepartment: string;
  peopleProject: string;

  personEditor: { personId?: string } | null;
  personDetailId: string | null;
  projectEditor: { projectId?: string } | null;
  projectDetailId: string | null;
  draft: Draft | null;
  conflict: { remote: RemoteEnvelope; remoteData: AppData } | null;
  unlockRequest: UnlockRequest | null;
  vaultKey: CryptoKey | null;
  pendingSyncAfterUnlock: boolean;
  justUnlockedFromRemote: boolean;

  conversations: Conversation[];
  activeConversationId: string | null;
  aiBusy: boolean;
  aiStreamingText: string;
  aiToolNames: string[];
  extractingIds: string[];

  syncState: 'idle' | 'syncing' | 'error';
  syncMessage: string | null;

  toasts: ToastItem[];
  paletteOpen: boolean;
  drawerOpen: boolean;

  init: () => Promise<void>;
  setPage: (page: Page) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  applyThemeFor: (theme: Settings['theme']) => void;
  toggleTheme: () => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  removeToast: (id: string) => void;

  setPeopleFilter: (patch: Partial<Pick<AppStore, 'peopleKeyword' | 'peopleStatus' | 'peopleDepartment' | 'peopleProject'>>) => void;
  clearPeopleFilters: () => void;

  openPersonEditor: (personId?: string) => void;
  closePersonEditor: () => void;
  openPersonDetail: (personId: string) => void;
  closePersonDetail: () => void;
  savePerson: (input: PersonInput, personId?: string) => Promise<void>;
  deletePerson: (personId: string) => Promise<void>;
  bulkUpdatePeople: (ids: string[], patch: { status?: string; department?: string }) => Promise<number>;
  bulkDeletePeople: (ids: string[]) => Promise<number>;
  exportPeopleCsv: (people: Person[]) => void;
  downloadPeopleTemplate: () => void;
  importPeople: (rows: PeopleImportRow[], mode: PeopleImportMode) => Promise<ApplyPeopleImportResult | null>;

  openProjectEditor: (projectId?: string) => void;
  closeProjectEditor: () => void;
  openProjectDetail: (projectId: string) => void;
  closeProjectDetail: () => void;
  saveProject: (input: ProjectInput, projectId?: string) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;

  addFiles: (files: File[]) => Promise<AttachmentMeta[]>;
  deleteAttachment: (id: string) => Promise<void>;
  downloadAttachment: (id: string) => Promise<void>;
  extractMaterial: (id: string) => Promise<void>;
  discardDraft: () => void;
  applyDraftSelected: (selectedIds: string[]) => Promise<void>;

  saveCustomField: (input: { id?: string; label: string; type: CustomFieldType; options: string[] }) => Promise<void>;
  deleteCustomField: (id: string) => Promise<void>;

  exportBackup: () => void;
  importBackup: (file: File) => Promise<void>;
  restoreSnapshot: (id: string) => Promise<void>;
  pruneSnapshots: (keep: number) => Promise<number>;
  clearAllData: () => Promise<void>;

  toggleDrawer: (open?: boolean) => void;
  setDrawerWidth: (width: number) => void;
  setPaletteOpen: (open: boolean) => void;

  newConversation: () => void;
  deleteConversation: (id: string) => void;
  setActiveConversation: (id: string) => void;
  sendChat: (text: string, files?: File[]) => Promise<void>;
  stopGeneration: () => void;

  testAi: (ai: AISettings) => Promise<{ ok: boolean; message: string }>;
  syncNow: (opts?: { silent?: boolean; auto?: boolean }) => Promise<void>;
  testWebDav: (cfg: WebDavSettings) => Promise<{ ok: boolean; message: string }>;
  resolveSyncConflict: (choice: 'local' | 'remote') => Promise<void>;
  enableEncryption: (passphrase: string) => Promise<void>;
  disableEncryption: () => void;
  submitUnlock: (passphrase: string) => Promise<boolean>;
  cancelUnlock: () => void;
}

const initialSettings = typeof window !== 'undefined' ? loadSettings() : null;

export const useAppStore = create<AppStore>((set, get) => ({
  ready: false,
  ws: initialWorkspaceSnapshot,
  settings: initialSettings ?? {
    ai: { preset: 'custom', baseUrl: '', apiKey: '', model: '' },
    webdav: { enabled: false, baseUrl: '', username: '', password: '', relayUrl: '', autoSync: true },
    encryption: { enabled: false, salt: null, verifier: null },
    theme: 'system',
    locale: 'zh-CN',
    deviceId: 'dev_browser',
    lastSyncedRevision: 0,
    lastSyncedAt: null,
    drawerWidth: 420,
  },
  page: 'people',

  peopleKeyword: '',
  peopleStatus: '',
  peopleDepartment: '',
  peopleProject: '',

  personEditor: null,
  personDetailId: null,
  projectEditor: null,
  projectDetailId: null,
  draft: null,
  conflict: null,
  unlockRequest: null,
  vaultKey: null,
  pendingSyncAfterUnlock: false,
  justUnlockedFromRemote: false,

  conversations: [],
  activeConversationId: null,
  aiBusy: false,
  aiStreamingText: '',
  aiToolNames: [],
  extractingIds: [],

  syncState: 'idle',
  syncMessage: null,

  toasts: [],
  paletteOpen: false,
  drawerOpen: false,

  init: async () => {
    if (get().ready || initializing) return;
    initializing = true;
    const settings = get().settings;
    try {
      applyTheme(settings.theme);
      if (window.matchMedia) {
        window
          .matchMedia('(prefers-color-scheme: dark)')
          .addEventListener('change', () => {
            if (get().settings.theme === 'system') applyTheme('system');
          });
      }
      const store = new IndexedDbLocalStore();
      const workspace = await Workspace.load(store);
      workspaceInstance = workspace;
      unsubscribeWorkspace?.();
      unsubscribeWorkspace = workspace.subscribe(() => set({ ws: workspace.getSnapshot() }));
      set({ ready: true, ws: workspace.getSnapshot(), conversations: loadConversations() });
      if (settings.webdav.enabled && settings.webdav.baseUrl.trim()) {
        if (settings.encryption.enabled && !get().vaultKey) {
          set({ syncMessage: 'locked' });
        } else {
          void get().syncNow({ silent: true });
        }
      }
    } catch (err) {
      console.error('初始化失败', err);
      get().pushToast(`${t('common.unknownError')}：${err instanceof Error ? err.message : String(err)}`, 'error');
      set({ ready: true });
    } finally {
      initializing = false;
    }
  },

  setPage: (page) => set({ page }),

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch };
    saveSettings(next);
    set({ settings: next });
    if ('theme' in patch) applyTheme(next.theme);
    if (patch.webdav && !autoSyncEligible(next)) {
      autoSyncPending = false;
      autoSyncRetryCount = 0;
      clearAutoSyncTimers();
    }
  },

  applyThemeFor: (theme) => {
    applyTheme(theme);
  },

  toggleTheme: () => {
    const effective = getEffectiveTheme(get().settings.theme);
    get().updateSettings({ theme: effective === 'dark' ? 'light' : 'dark' });
  },

  pushToast: (message, tone = 'info') => {
    const id = createId('toast');
    set((s) => ({ toasts: [...s.toasts, { id, message, tone }] }));
    setTimeout(() => get().removeToast(id), 3800);
  },

  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),

  setPeopleFilter: (patch) => set(patch),
  clearPeopleFilters: () => set({ peopleKeyword: '', peopleStatus: '', peopleDepartment: '', peopleProject: '' }),

  openPersonEditor: (personId) => set({ personEditor: personId ? { personId } : {}, personDetailId: null }),
  closePersonEditor: () => set({ personEditor: null }),
  openPersonDetail: (personId) => set({ personDetailId: personId }),
  closePersonDetail: () => set({ personDetailId: null }),

  savePerson: async (input, personId) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const now = new Date().toISOString();
    const assignments = dedupeAssignments(input.projectRoles ?? []);
    if (personId) {
      await ws.mutate(`编辑人员：${input.name}`, (data) => {
        const p = data.people.find((x) => x.id === personId);
        if (!p) return;
        p.name = input.name;
        p.phone = input.phone;
        p.email = input.email;
        p.department = input.department;
        p.title = input.title;
        p.role = input.role;
        p.skills = input.skills ?? [];
        p.status = input.status ?? p.status;
        p.projectRoles = assignments;
        p.notes = input.notes;
        p.custom = input.custom ?? {};
        p.updatedAt = now;
        syncPersonProjects(data, p);
      });
    } else {
      await ws.mutate(`新建人员：${input.name}`, (data) => {
        const person: Person = {
          id: createId('per'),
          name: input.name,
          phone: input.phone,
          email: input.email,
          department: input.department,
          title: input.title,
          role: input.role,
          skills: input.skills ?? [],
          status: input.status ?? 'active',
          projectRoles: assignments,
          notes: input.notes,
          custom: input.custom ?? {},
          attachmentIds: [],
          createdAt: now,
          updatedAt: now,
        };
        data.people.push(person);
        syncPersonProjects(data, person);
      });
    }
    set({ personEditor: null });
    scheduleAutoSync();
    get().pushToast(t('people.saved', { name: input.name }));
  },

  deletePerson: async (personId) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const person = ws.getSnapshot().data.people.find((p) => p.id === personId);
    if (!person) return;
    await ws.mutate(`删除人员：${person.name}`, (data) => {
      data.people = data.people.filter((p) => p.id !== personId);
      for (const project of data.projects) {
        if (project.memberIds.includes(personId)) {
          project.memberIds = project.memberIds.filter((id) => id !== personId);
          project.updatedAt = new Date().toISOString();
        }
      }
    });
    set({ personDetailId: null, personEditor: null });
    scheduleAutoSync();
    get().pushToast(t('people.deleted', { name: person.name }));
  },

  bulkUpdatePeople: async (ids, patch) => {
    const ws = workspaceInstance;
    if (!ws || ids.length === 0) return 0;
    const label =
      patch.status !== undefined
        ? t('people.bulkStatusLabel', { count: ids.length })
        : t('people.bulkDepartmentLabel', { count: ids.length });
    const changed = await ws.bulkUpdatePeople(ids, patch, label);
    if (changed > 0) {
      scheduleAutoSync();
      get().pushToast(t('people.bulkUpdated', { count: changed }));
    } else {
      get().pushToast(t('people.bulkNoChange'));
    }
    return changed;
  },

  bulkDeletePeople: async (ids) => {
    const ws = workspaceInstance;
    if (!ws || ids.length === 0) return 0;
    const removed = await ws.bulkDeletePeople(ids);
    if (removed > 0) {
      set({ personDetailId: null, personEditor: null });
      scheduleAutoSync();
      get().pushToast(t('people.bulkDeleted', { count: removed }));
    }
    return removed;
  },

  exportPeopleCsv: (people) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const csv = serializePeopleCsv(ws.getSnapshot().data, people);
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    downloadBlob(blob, `askproject-people-${stamp}.csv`);
    get().pushToast(t('people.exported', { count: people.length }));
  },

  downloadPeopleTemplate: () => {
    const ws = workspaceInstance;
    if (!ws) return;
    const csv = peopleImportTemplate(ws.getSnapshot().data);
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, 'askproject-people-template.csv');
    get().pushToast(t('people.templateDownloaded'));
  },

  importPeople: async (rows, mode) => {
    const ws = workspaceInstance;
    if (!ws) return null;
    try {
      const res = await ws.importPeople(rows, mode);
      if (res.created + res.updated > 0) {
        set({ personDetailId: null, personEditor: null });
        scheduleAutoSync();
      }
      if (res.created + res.updated + res.skipped > 0) {
        get().pushToast(t('people.imported', { created: res.created, updated: res.updated, skipped: res.skipped }));
      }
      return res;
    } catch (err) {
      get().pushToast(`${t('people.importFailed')}：${err instanceof Error ? err.message : String(err)}`, 'error');
      return null;
    }
  },

  openProjectEditor: (projectId) => set({ projectEditor: projectId ? { projectId } : {}, projectDetailId: null }),
  closeProjectEditor: () => set({ projectEditor: null }),
  openProjectDetail: (projectId) => set({ projectDetailId: projectId }),
  closeProjectDetail: () => set({ projectDetailId: null }),

  saveProject: async (input, projectId) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const now = new Date().toISOString();
    const memberIds = [...new Set(input.memberIds)];
    if (projectId) {
      await ws.mutate(`编辑项目：${input.name}`, (data) => {
        const project = data.projects.find((p) => p.id === projectId);
        if (!project) return;
        project.name = input.name;
        project.description = input.description;
        project.status = input.status;
        project.memberIds = memberIds;
        project.updatedAt = now;
        for (const person of data.people) {
          const has = person.projectRoles.some((r) => r.projectId === projectId);
          const should = memberIds.includes(person.id);
          if (should && !has) {
            person.projectRoles.push({ projectId });
            person.updatedAt = now;
          } else if (!should && has) {
            person.projectRoles = person.projectRoles.filter((r) => r.projectId !== projectId);
            person.updatedAt = now;
          }
        }
      });
    } else {
      await ws.mutate(`新建项目：${input.name}`, (data) => {
        const project: Project = {
          id: createId('prj'),
          name: input.name,
          description: input.description,
          status: input.status,
          memberIds,
          createdAt: now,
          updatedAt: now,
        };
        data.projects.push(project);
        for (const person of data.people) {
          if (memberIds.includes(person.id) && !person.projectRoles.some((r) => r.projectId === project.id)) {
            person.projectRoles.push({ projectId: project.id });
            person.updatedAt = now;
          }
        }
      });
    }
    set({ projectEditor: null });
    scheduleAutoSync();
    get().pushToast(t('projects.saved', { name: input.name }));
  },

  deleteProject: async (projectId) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const project = ws.getSnapshot().data.projects.find((p) => p.id === projectId);
    if (!project) return;
    await ws.mutate(`删除项目：${project.name}`, (data) => {
      data.projects = data.projects.filter((p) => p.id !== projectId);
      const now = new Date().toISOString();
      for (const person of data.people) {
        if (person.projectRoles.some((r) => r.projectId === projectId)) {
          person.projectRoles = person.projectRoles.filter((r) => r.projectId !== projectId);
          person.updatedAt = now;
        }
      }
    });
    set({ projectEditor: null, projectDetailId: null });
    scheduleAutoSync();
    get().pushToast(t('projects.deleted', { name: project.name }));
  },

  addFiles: async (files) => {
    const ws = workspaceInstance;
    if (!ws) return [];
    const accepted: AttachmentMeta[] = [];
    for (const file of files) {
      if (!isSupportedFile(file.name)) {
        get().pushToast(t('materials.unsupported', { name: file.name }), 'error');
        continue;
      }
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        get().pushToast(t('materials.tooLarge', { name: file.name, max: MAX_FILE_MB }), 'error');
        continue;
      }
      const ext = getExtension(file.name);
      const meta: AttachmentMeta = {
        id: createId('att'),
        name: file.name,
        mime: file.type || mimeFromExt(ext),
        size: file.size,
        uploadedAt: new Date().toISOString(),
        parsed: false,
      };
      await ws.addAttachment(meta, file);
      accepted.push(meta);
    }
    if (accepted.length) {
      scheduleAutoSync();
      get().pushToast(t('materials.uploaded', { count: accepted.length }));
    }
    return accepted;
  },

  deleteAttachment: async (id) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const meta = ws.getSnapshot().data.attachments.find((a) => a.id === id);
    if (!meta) return;
    await ws.removeAttachment(id);
    scheduleAutoSync();
    get().pushToast(t('materials.deleted', { name: meta.name }));
  },

  downloadAttachment: async (id) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const meta = ws.getSnapshot().data.attachments.find((a) => a.id === id);
    if (!meta) return;
    try {
      const blob = await ws.getAttachmentBlob(id);
      if (!blob) {
        get().pushToast(t('materials.fileMissing', { name: meta.name }), 'error');
        return;
      }
      downloadBlob(blob, meta.name);
    } catch (err) {
      get().pushToast(`${t('materials.downloadFailed', { name: meta.name })}：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  },

  extractMaterial: async (id) => {
    const ws = workspaceInstance;
    if (!ws) return;
    if (get().extractingIds.includes(id)) return;
    const data = ws.getSnapshot().data;
    const meta = data.attachments.find((a) => a.id === id);
    if (!meta) return;
    const client = makeClient(get().settings.ai);
    if (!client) {
      get().pushToast(t('materials.needAi'), 'error');
      return;
    }
    set((s) => ({ extractingIds: [...s.extractingIds, id] }));
    get().pushToast(t('materials.extractStarted', { name: meta.name }));
    try {
      const blob = await ws.getAttachmentBlob(id);
      if (!blob) throw new Error('本地找不到该资料文件');
      const parsed = await parseFile(new File([blob], meta.name, { type: meta.mime }));
      const ctx = {
        customFields: data.customFields,
        existingPeople: data.people.map((p) => ({ id: p.id, name: p.name })),
        fileName: meta.name,
      };
      const extraction =
        parsed.kind === 'image'
          ? await extractFromImage(client, ctx, parsed.dataUrl ?? '')
          : await extractFromText(client, ctx, parsed.text ?? '');
      const draft = buildDraftFromExtraction(extraction, ws.getSnapshot().data, {
        attachmentIds: [id],
        source: 'files',
      });
      if (!draft.items.length) {
        get().pushToast(t('materials.extractEmpty'));
        return;
      }
      set({ draft });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      get().pushToast(t('materials.extractFailed', { name: meta.name, message }), 'error');
    } finally {
      set((s) => ({ extractingIds: s.extractingIds.filter((x) => x !== id) }));
    }
  },

  discardDraft: () => {
    set({ draft: null });
    get().pushToast(t('draft.discarded'));
  },

  applyDraftSelected: async (selectedIds) => {
    const ws = workspaceInstance;
    const draft = get().draft;
    if (!ws || !draft) return;
    try {
      const res = await ws.applyDraft(draft, selectedIds);
      if (res.applied > 0) {
        for (const id of draft.attachmentIds) await ws.markAttachmentParsed(id);
        scheduleAutoSync();
        get().pushToast(t('draft.applied', { count: res.applied }));
      }
      set({ draft: null });
    } catch (err) {
      get().pushToast(`${t('common.unknownError')}：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  },

  saveCustomField: async (input) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const label = input.label.trim();
    if (!label) return;
    if (input.id) {
      await ws.mutate(`编辑自定义字段：${label}`, (data) => {
        const def = data.customFields.find((f) => f.id === input.id);
        if (def) {
          def.label = label;
          def.options = input.options;
        }
      });
    } else {
      const def: CustomFieldDef = {
        id: createId('cf'),
        label,
        type: input.type,
        options: input.type === 'select' || input.type === 'multiselect' ? input.options : [],
      };
      await ws.mutate(`添加自定义字段：${label}`, (data) => {
        data.customFields.push(def);
      });
    }
    get().pushToast(t('settings.fields.saved'));
    scheduleAutoSync();
  },

  deleteCustomField: async (id) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const def = ws.getSnapshot().data.customFields.find((f) => f.id === id);
    if (!def) return;
    await ws.mutate(`删除自定义字段：${def.label}`, (data) => {
      data.customFields = data.customFields.filter((f) => f.id !== id);
      for (const p of data.people) delete p.custom[id];
    });
    get().pushToast(t('settings.fields.deleted'));
    scheduleAutoSync();
  },

  exportBackup: () => {
    const ws = workspaceInstance;
    if (!ws) return;
    const payload = {
      app: 'askproject',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: ws.getSnapshot().data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    downloadBlob(blob, `askproject-backup-${stamp}.json`);
    get().pushToast(t('settings.data.exported'));
  },

  importBackup: async (file) => {
    const ws = workspaceInstance;
    if (!ws) return;
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const data = normalizeBackup(raw);
      if (!data) {
        get().pushToast(t('settings.data.importInvalid'), 'error');
        return;
      }
      await ws.importData(data);
      scheduleAutoSync();
      get().pushToast(t('settings.data.imported'));
    } catch {
      get().pushToast(t('settings.data.importInvalid'), 'error');
    }
  },

  restoreSnapshot: async (id) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const ok = await ws.restoreSnapshot(id);
    if (ok) {
      scheduleAutoSync();
      get().pushToast(t('settings.data.restored'));
    }
  },

  pruneSnapshots: async (keep) => {
    const ws = workspaceInstance;
    if (!ws) return 0;
    const removed = await ws.pruneSnapshots(keep);
    get().pushToast(removed > 0 ? t('settings.data.pruned', { count: removed }) : t('settings.data.pruneNone'));
    return removed;
  },

  clearAllData: async () => {
    const ws = workspaceInstance;
    if (!ws) return;
    await ws.clearAllData();
    set({ personDetailId: null, projectDetailId: null });
    scheduleAutoSync();
    get().pushToast(t('settings.data.cleared'));
  },

  toggleDrawer: (open) => set((s) => ({ drawerOpen: open ?? !s.drawerOpen })),
  setDrawerWidth: (width) => {
    const clamped = Math.round(Math.min(720, Math.max(320, width)));
    get().updateSettings({ drawerWidth: clamped });
  },
  setPaletteOpen: (open) => set({ paletteOpen: open }),

  newConversation: () => {
    const now = new Date().toISOString();
    const conv: Conversation = {
      id: createId('conv'),
      title: t('ai.newChat'),
      turns: [],
      createdAt: now,
      updatedAt: now,
    };
    const conversations = [conv, ...get().conversations];
    persistConversations(conversations);
    set({ conversations, activeConversationId: conv.id, aiBusy: false, aiStreamingText: '', aiToolNames: [] });
  },

  deleteConversation: (id) => {
    const conversations = get().conversations.filter((c) => c.id !== id);
    persistConversations(conversations);
    const active = get().activeConversationId === id ? (conversations[0]?.id ?? null) : get().activeConversationId;
    set({ conversations, activeConversationId: active });
  },

  setActiveConversation: (id) => set({ activeConversationId: id, aiStreamingText: '', aiToolNames: [] }),

  sendChat: async (text, files) => {
    if (get().aiBusy) return;
    const trimmed = text.trim();
    if (!trimmed && (!files || files.length === 0)) return;
    const ws = workspaceInstance;
    if (!ws) return;
    const client = makeClient(get().settings.ai);
    if (!client) {
      get().pushToast(t('ai.needConfig'), 'error');
      return;
    }
    if (get().activeConversationId === null) get().newConversation();
    const convId = get().activeConversationId!;

    const addTurn = (turn: ChatTurn): void => {
      const now = new Date().toISOString();
      const conversations = get().conversations.map((c) => {
        if (c.id !== convId) return c;
        const turns = [...c.turns, turn];
        const firstUser = turns.find((x) => x.role === 'user');
        return {
          ...c,
          turns,
          title: firstUser ? (firstUser.content || t('ai.untitled')).slice(0, 28) : c.title,
          updatedAt: now,
        };
      });
      persistConversations(conversations);
      set({ conversations });
    };

    let attachmentIds: string[] = [];
    if (files && files.length > 0) {
      const metas = await get().addFiles(files);
      attachmentIds = metas.map((m) => m.id);
      if (!attachmentIds.length) return;
    }

    const userTurn: ChatTurn = {
      id: createId('turn'),
      role: 'user',
      content: trimmed || t('ai.attachedFiles'),
      createdAt: new Date().toISOString(),
      ...(attachmentIds.length ? { attachmentIds } : {}),
    };
    addTurn(userTurn);

    set({ aiBusy: true, aiStreamingText: '', aiToolNames: [] });
    abortController = new AbortController();

    try {
      if (attachmentIds.length > 0) {
        const data = ws.getSnapshot().data;
        const combined: ExtractionResult = { people: [] };
        const summaries: string[] = [];
        for (const id of attachmentIds) {
          const meta = data.attachments.find((a) => a.id === id);
          if (!meta) continue;
          const blob = await ws.getAttachmentBlob(id);
          if (!blob) continue;
          const parsed = await parseFile(new File([blob], meta.name, { type: meta.mime }));
          const ctx = {
            customFields: data.customFields,
            existingPeople: data.people.map((p) => ({ id: p.id, name: p.name })),
            fileName: meta.name,
          };
          const ex =
            parsed.kind === 'image'
              ? await extractFromImage(client, ctx, parsed.dataUrl ?? '')
              : await extractFromText(client, ctx, parsed.text ?? '');
          combined.people.push(...ex.people);
          if (ex.summary) summaries.push(ex.summary);
        }
        combined.summary = summaries.join('；') || undefined;
        const draft = buildDraftFromExtraction(combined, ws.getSnapshot().data, {
          attachmentIds,
          source: 'files',
        });
        if (draft.items.length > 0) {
          set({ draft });
          addTurn({
            id: createId('turn'),
            role: 'assistant',
            content: t('ai.draftReady', { summary: draft.summary }),
            createdAt: new Date().toISOString(),
          });
        } else {
          addTurn({
            id: createId('turn'),
            role: 'assistant',
            content: t('materials.extractEmpty'),
            createdAt: new Date().toISOString(),
          });
        }
      } else {
        const conv = get().conversations.find((c) => c.id === convId);
        const history = conv ? conversationMessages(conv.turns) : [{ role: 'user' as const, content: trimmed }];
        const tools = buildDataTools(() => workspaceInstance?.getSnapshot().data ?? ws.getSnapshot().data);
        const res = await runAgent({
          client,
          systemPrompt: buildSystemPrompt(ws.getSnapshot().data),
          history,
          tools,
          signal: abortController.signal,
          onDelta: (chunk) => set((s) => ({ aiStreamingText: s.aiStreamingText + chunk })),
          onToolCall: ({ name }) => set((s) => ({ aiToolNames: [...s.aiToolNames, name] })),
        });
        addTurn({
          id: createId('turn'),
          role: 'assistant',
          content: res.reply || '…',
          createdAt: new Date().toISOString(),
          toolNames: [...new Set(res.toolNames)],
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        addTurn({
          id: createId('turn'),
          role: 'assistant',
          content: get().aiStreamingText || t('ai.stopped'),
          createdAt: new Date().toISOString(),
        });
      } else {
        const message = err instanceof Error ? err.message : String(err);
        addTurn({
          id: createId('turn'),
          role: 'assistant',
          content: t('ai.error', { message }),
          createdAt: new Date().toISOString(),
          error: message,
        });
      }
    } finally {
      abortController = null;
      set({ aiBusy: false, aiStreamingText: '', aiToolNames: [] });
    }
  },

  stopGeneration: () => {
    abortController?.abort();
  },

  testAi: async (ai) => {
    const client = makeClient(ai);
    if (!client) return { ok: false, message: t('settings.ai.needUrl') };
    try {
      const res = await client.chat([{ role: 'user', content: '请只回复两个字母：ok' }]);
      const text = contentToText(res.content).trim() || 'ok';
      return { ok: true, message: text.slice(0, 60) };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },

  syncNow: async (opts = {}) => {
    const ws = workspaceInstance;
    if (!ws) return;
    const state = get();
    const { webdav, encryption } = state.settings;
    if (!webdav.enabled || !webdav.baseUrl.trim()) {
      if (!opts.silent) get().pushToast(t('settings.sync.needConfig'), 'error');
      return;
    }
    if (state.syncState === 'syncing') return;
    if (encryption.enabled && !state.vaultKey) {
      set({
        unlockRequest: { salt: encryption.salt, verifier: encryption.verifier, newDevice: false },
        pendingSyncAfterUnlock: true,
      });
      return;
    }

    const buildEngine = (): SyncEngine => {
      const adapter = new WebDavAdapter({
        baseUrl: webdav.baseUrl.trim(),
        username: webdav.username,
        password: webdav.password,
        relayUrl: webdav.relayUrl.trim() || undefined,
      });
      const host: SyncHost = {
        getData: () => ws.getSnapshot().data,
        getLocalRevision: () => ws.getSnapshot().revision,
        getLastSyncedRevision: () => get().settings.lastSyncedRevision,
        setLastSyncedRevision: async (revision) => {
          get().updateSettings({ lastSyncedRevision: revision, lastSyncedAt: new Date().toISOString() });
        },
        applyRemote: async (data, revision) => {
          await ws.replaceFromRemote(data, revision);
        },
        getKey: () => get().vaultKey,
        getSalt: () => get().settings.encryption.salt,
        hasLocalData: () => {
          const snap = ws.getSnapshot();
          return (
            snap.revision > 0 ||
            snap.data.people.length > 0 ||
            snap.data.projects.length > 0 ||
            snap.data.attachments.length > 0
          );
        },
        deviceId: get().settings.deviceId,
      };
      const blobs = {
        getAttachmentBlob: (id: string) => ws.getAttachmentBlob(id),
        putAttachmentBlob: (id: string, blob: Blob) => ws.putAttachmentBlob(id, blob),
      };
      return new SyncEngine(adapter, host, blobs);
    };

    set({ syncState: 'syncing', syncMessage: null });
    lastAutoSyncAttemptAt = Date.now();
    const changeSeqAtStart = localChangeSeq;
    try {
      const result = await buildEngine().sync();
      const changedDuringSync = localChangeSeq !== changeSeqAtStart;
      if (result.status === 'conflict') {
        noteSyncSuccess(changedDuringSync);
        set({ syncState: 'idle', conflict: { remote: result.remote, remoteData: result.remoteData } });
        return;
      }
      const message =
        result.status === 'up-to-date'
          ? t('settings.sync.upToDate')
          : result.status === 'pushed'
            ? t('settings.sync.pushed', { revision: result.revision })
            : t('settings.sync.pulled', { revision: result.revision });
      noteSyncSuccess(changedDuringSync);
      set({ syncState: 'idle', syncMessage: message });
      if (result.status !== 'up-to-date' && !opts.silent) get().pushToast(message);
    } catch (err) {
      if (err instanceof SyncError && err.code === 'NEED_PASSPHRASE') {
        const salt = typeof err.details?.salt === 'string' ? err.details.salt : null;
        set({
          syncState: 'idle',
          unlockRequest: { salt, verifier: null, newDevice: true },
          pendingSyncAfterUnlock: true,
        });
        return;
      }
      if (err instanceof SyncError && err.code === 'DECRYPT_FAILED') {
        if (get().justUnlockedFromRemote) {
          get().updateSettings({ encryption: { enabled: false, salt: null, verifier: null } });
          set({ vaultKey: null, justUnlockedFromRemote: false });
        }
        const message = t('settings.sync.failed', { message: err.message });
        set({ syncState: 'error', syncMessage: message });
        get().pushToast(message, 'error');
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const message = t('settings.sync.failed', { message: msg });
      set({ syncState: 'error', syncMessage: message });
      if (!opts.silent) get().pushToast(message, 'error');
    }
  },

  testWebDav: async (cfg) => {
    try {
      const adapter = new WebDavAdapter({
        baseUrl: cfg.baseUrl.trim(),
        username: cfg.username,
        password: cfg.password,
        relayUrl: cfg.relayUrl.trim() || undefined,
      });
      await adapter.ping();
      return { ok: true, message: '' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },

  resolveSyncConflict: async (choice) => {
    const conflict = get().conflict;
    const ws = workspaceInstance;
    if (!conflict || !ws) return;
    const { webdav } = get().settings;
    try {
      const adapter = new WebDavAdapter({
        baseUrl: webdav.baseUrl.trim(),
        username: webdav.username,
        password: webdav.password,
        relayUrl: webdav.relayUrl.trim() || undefined,
      });
      const host: SyncHost = {
        getData: () => ws.getSnapshot().data,
        getLocalRevision: () => ws.getSnapshot().revision,
        getLastSyncedRevision: () => get().settings.lastSyncedRevision,
        setLastSyncedRevision: async (revision) => {
          get().updateSettings({ lastSyncedRevision: revision, lastSyncedAt: new Date().toISOString() });
        },
        applyRemote: async (data, revision) => {
          await ws.replaceFromRemote(data, revision);
        },
        getKey: () => get().vaultKey,
        getSalt: () => get().settings.encryption.salt,
        hasLocalData: () => true,
        deviceId: get().settings.deviceId,
      };
      const blobs = {
        getAttachmentBlob: (id: string) => ws.getAttachmentBlob(id),
        putAttachmentBlob: (id: string, blob: Blob) => ws.putAttachmentBlob(id, blob),
      };
      const engine = new SyncEngine(adapter, host, blobs);
      const res = await engine.resolveConflict(conflict.remote, choice);
      const message =
        res.status === 'pushed'
          ? t('settings.sync.pushed', { revision: res.revision })
          : t('settings.sync.pulled', { revision: res.revision });
      set({ conflict: null, syncState: 'idle', syncMessage: message });
      noteSyncSuccess(false);
      get().pushToast(message);
    } catch (err) {
      const message = t('settings.sync.failed', { message: err instanceof Error ? err.message : String(err) });
      lastAutoSyncAttemptAt = Date.now();
      set({ conflict: null, syncState: 'error', syncMessage: message });
      get().pushToast(message, 'error');
    }
  },

  enableEncryption: async (passphrase) => {
    const material = await createVault(passphrase);
    const encryption: EncryptionSettings = { enabled: true, salt: material.salt, verifier: material.verifier };
    get().updateSettings({ encryption, lastSyncedRevision: -1 });
    set({ vaultKey: material.key });
    get().pushToast(t('settings.encryption.enabled'));
  },

  disableEncryption: () => {
    get().updateSettings({
      encryption: { enabled: false, salt: null, verifier: null },
      lastSyncedRevision: -1,
    });
    set({ vaultKey: null });
    get().pushToast(t('settings.encryption.disabled'));
  },

  submitUnlock: async (passphrase) => {
    const request = get().unlockRequest;
    if (!request) return false;
    try {
      if (!request.newDevice && request.salt && request.verifier) {
        const key = await unlockVault(passphrase, request.salt, request.verifier);
        set({ vaultKey: key, unlockRequest: null });
      } else {
        if (!request.salt) return false;
        const key = await deriveVaultKey(passphrase, base64ToBytes(request.salt));
        const verifier = await makeVerifier(key);
        get().updateSettings({ encryption: { enabled: true, salt: request.salt, verifier } });
        set({ vaultKey: key, unlockRequest: null, justUnlockedFromRemote: true });
      }
    } catch {
      return false;
    }
    get().pushToast(t('settings.encryption.unlocked'));
    if (get().pendingSyncAfterUnlock) {
      set({ pendingSyncAfterUnlock: false });
      void get().syncNow();
    } else if (autoSyncPending) {
      scheduleAutoSync();
    }
    return true;
  },

  cancelUnlock: () => set({ unlockRequest: null, pendingSyncAfterUnlock: false }),
}));

/** 供测试或特殊场景访问当前工作区实例 */
export function getWorkspaceInstance(): Workspace | null {
  return workspaceInstance;
}