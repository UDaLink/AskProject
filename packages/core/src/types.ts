export const SCHEMA_VERSION = 1;

export type PersonStatus = 'active' | 'leave' | 'inactive';

export interface ProjectAssignment {
  projectId: string;
  role?: string;
}

export type CustomFieldType = 'text' | 'number' | 'date' | 'select' | 'multiselect';
export type CustomFieldValue = string | number | string[] | null;

export interface CustomFieldDef {
  id: string;
  label: string;
  type: CustomFieldType;
  options: string[];
}

export interface Person {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  department?: string;
  title?: string;
  role?: string;
  skills: string[];
  status: PersonStatus | string;
  projectRoles: ProjectAssignment[];
  notes?: string;
  custom: Record<string, CustomFieldValue>;
  attachmentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  status: 'planning' | 'active' | 'done' | 'archived' | string;
  memberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  uploadedAt: string;
  parsed: boolean;
}

export interface AppData {
  schemaVersion: number;
  people: Person[];
  projects: Project[];
  customFields: CustomFieldDef[];
  attachments: AttachmentMeta[];
  updatedAt: string;
}

export function createEmptyData(now: string = new Date().toISOString()): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    people: [],
    projects: [],
    customFields: [],
    attachments: [],
    updatedAt: now,
  };
}

export interface PersonInput {
  name: string;
  phone?: string;
  email?: string;
  department?: string;
  title?: string;
  role?: string;
  skills?: string[];
  status?: string;
  projectRoles?: ProjectAssignment[];
  notes?: string;
  custom?: Record<string, CustomFieldValue>;
}

export interface DraftItem {
  id: string;
  kind: 'create' | 'update';
  personId?: string;
  personName: string;
  after: PersonInput;
  before?: PersonInput;
  matchedBy?: 'id' | 'name';
  /** 提示码（由界面翻译），例如 no_match_for_update */
  warnings?: string[];
}

export interface Draft {
  id: string;
  createdAt: string;
  source: 'files' | 'text';
  attachmentIds: string[];
  summary: string;
  items: DraftItem[];
  /** 需要随草稿一并新建的项目名称 */
  projectsToCreate: string[];
  status: 'pending' | 'applied' | 'discarded';
}

export interface ExtractionPerson {
  action?: 'create' | 'update';
  id?: string;
  name: string;
  phone?: string;
  email?: string;
  department?: string;
  title?: string;
  role?: string;
  skills?: string[];
  status?: string;
  notes?: string;
  custom?: Record<string, unknown>;
  projects?: Array<{ name: string; role?: string }>;
}

export interface ExtractionResult {
  summary?: string;
  people: ExtractionPerson[];
}

export interface HistorySnapshot {
  id: string;
  createdAt: string;
  label: string;
  data: AppData;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachmentIds?: string[];
  toolNames?: string[];
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  turns: ChatTurn[];
  createdAt: string;
  updatedAt: string;
}