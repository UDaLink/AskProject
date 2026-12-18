import { createId } from '@askproject/core';

export interface AISettings {
  preset: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface WebDavSettings {
  enabled: boolean;
  baseUrl: string;
  username: string;
  password: string;
  relayUrl: string;
  /** 数据修改后自动同步（默认开启，带防抖、最小间隔与失败退避） */
  autoSync: boolean;
}

export interface EncryptionSettings {
  enabled: boolean;
  salt: string | null;
  verifier: string | null;
}

export interface Settings {
  ai: AISettings;
  webdav: WebDavSettings;
  encryption: EncryptionSettings;
  theme: 'light' | 'dark' | 'system';
  locale: 'zh-CN';
  deviceId: string;
  lastSyncedRevision: number;
  lastSyncedAt: string | null;
  drawerWidth: number;
}

export interface AIPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  keyHint?: string;
}

/** 常见服务商预设（模型名以服务商最新文档为准，可手动修改） */
export const AI_PRESETS: AIPreset[] = [
  {
    id: 'doubao',
    label: '豆包（火山方舟）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-seed-1-6-250615',
  },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'kimi', label: 'Kimi（月之暗面）', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  {
    id: 'qwen',
    label: '通义千问（百炼）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'ollama', label: 'Ollama（本地模型）', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
  { id: 'custom', label: '自定义（OpenAI 兼容）', baseUrl: '', model: '' },
];

const STORAGE_KEY = 'askproject.settings.v1';

export function defaultSettings(): Settings {
  return {
    ai: { preset: 'custom', baseUrl: '', apiKey: '', model: '' },
    webdav: { enabled: false, baseUrl: '', username: '', password: '', relayUrl: '', autoSync: true },
    encryption: { enabled: false, salt: null, verifier: null },
    theme: 'system',
    locale: 'zh-CN',
    deviceId: createId('dev'),
    lastSyncedRevision: 0,
    lastSyncedAt: null,
    drawerWidth: 420,
  };
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...base,
      ...parsed,
      ai: { ...base.ai, ...(parsed.ai ?? {}) },
      webdav: { ...base.webdav, ...(parsed.webdav ?? {}) },
      encryption: { ...base.encryption, ...(parsed.encryption ?? {}) },
      deviceId: parsed.deviceId || base.deviceId,
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 本地存储不可用时静默忽略（隐私模式等）
  }
}

/** 应用主题到 <html data-theme>，返回实际生效的深浅色 */
export function applyTheme(theme: Settings['theme']): 'light' | 'dark' {
  let effective: 'light' | 'dark';
  if (theme === 'system') {
    effective = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } else {
    effective = theme;
  }
  document.documentElement.dataset.theme = effective;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', effective === 'dark' ? '#1c1c1e' : '#007AFF');
  return effective;
}

export function getEffectiveTheme(theme: Settings['theme']): 'light' | 'dark' {
  if (theme === 'system') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return theme;
}