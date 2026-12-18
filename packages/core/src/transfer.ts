import { createId } from './id';
import type {
  AppData,
  CustomFieldDef,
  CustomFieldValue,
  Person,
  PersonInput,
  Project,
  ProjectAssignment,
} from './types';

export type PeopleImportMode = 'skip' | 'update';

export type PeopleImportIssueCode =
  | 'missing_name'
  | 'invalid_status'
  | 'invalid_number'
  | 'invalid_option'
  | 'duplicate_in_file';

export interface PeopleImportIssue {
  code: PeopleImportIssueCode;
  /** 出问题的字段名称（自定义字段或内置字段） */
  field?: string;
  value?: string;
  /** duplicate_in_file：首次出现的行号（与表格行号一致） */
  row?: number;
}

export interface ImportedProjectRef {
  name: string;
  role?: string;
}

export interface PeopleImportRow {
  /** 在原始表格（或工作表）中的行号，从 1 开始，含表头行 */
  rowNumber: number;
  name: string;
  input: PersonInput;
  projects: ImportedProjectRef[];
  issues: PeopleImportIssue[];
  /** 已存在的同名人员（按姓名不区分大小写匹配） */
  existingId?: string;
}

export interface PeopleImportTable {
  rows: PeopleImportRow[];
  /** 是否缺少可识别的「姓名」列 */
  missingName: boolean;
  /** 未被识别、将被忽略的表头 */
  unknownHeaders: string[];
}

export interface ApplyPeopleImportResult {
  data: AppData;
  created: number;
  updated: number;
  skipped: number;
  createdProjects: string[];
}

type CoreFieldKey =
  | 'name'
  | 'phone'
  | 'email'
  | 'department'
  | 'title'
  | 'role'
  | 'skills'
  | 'status'
  | 'projects'
  | 'notes';

const FIELD_ALIASES: Record<CoreFieldKey, string[]> = {
  name: ['姓名', '名字', '人员姓名', '名称', 'name', 'fullname'],
  phone: ['电话', '手机', '手机号', '手机号码', '联系电话', 'phone', 'mobile', 'tel', 'telephone', 'phonenumber'],
  email: ['邮箱', '电子邮箱', '电子邮件', 'email', 'mail'],
  department: ['部门', 'department', 'dept'],
  title: ['岗位', '职位', '职务', 'title', 'position', 'job', 'jobtitle'],
  role: ['角色', '项目角色', 'role'],
  skills: ['技能', '技能标签', 'skills', 'skill'],
  status: ['任职状态', '状态', '人员状态', 'status'],
  projects: ['所属项目', '项目', '参与项目', 'projects', 'project'],
  notes: ['备注', '说明', 'notes', 'note', 'remark', 'remarks'],
};

const STATUS_ALIASES: Record<string, string> = {
  active: 'active',
  在职: 'active',
  正式: 'active',
  leave: 'leave',
  休假: 'leave',
  请假: 'leave',
  inactive: 'inactive',
  离职: 'inactive',
  已离职: 'inactive',
  非在职: 'inactive',
};

const STATUS_LABELS: Record<string, string> = {
  active: '在职',
  leave: '休假',
  inactive: '离职',
};

/** 标准化表头：去空白与常见标点并转小写，便于匹配中英文别名 */
export function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_\-/·（）()【】[\]*＊:：]/g, '');
}

export function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function peopleStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function parseStatus(raw: string): string | undefined {
  return STATUS_ALIASES[raw.trim().toLowerCase()] ?? STATUS_ALIASES[raw.trim()];
}

function splitList(raw: string): string[] {
  return raw
    .split(/[,，;；、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseProjects(raw: string): ImportedProjectRef[] {
  const out: ImportedProjectRef[] = [];
  const seen = new Set<string>();
  for (const item of raw.split(/[;；\n]/)) {
    const text = item.trim();
    if (!text) continue;
    const match = text.match(/^([^:：]+?)\s*[:：]\s*(.*)$/);
    const name = (match ? match[1] : text).trim();
    const role = (match ? match[2] : '').trim();
    if (!name) continue;
    const key = normalizeNameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(role ? { name, role } : { name });
  }
  return out;
}

type HeaderTarget =
  | { kind: 'core'; field: CoreFieldKey }
  | { kind: 'custom'; def: CustomFieldDef };

function resolveHeader(raw: string, customFields: CustomFieldDef[]): HeaderTarget | null {
  const norm = normalizeHeader(raw);
  if (!norm) return null;
  for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<[CoreFieldKey, string[]]>) {
    if (aliases.some((a) => normalizeHeader(a) === norm)) return { kind: 'core', field };
  }
  for (const def of customFields) {
    if (normalizeHeader(def.label) === norm) return { kind: 'custom', def };
  }
  return null;
}

function parseCustomValue(
  def: CustomFieldDef,
  raw: string,
  issues: PeopleImportIssue[],
): CustomFieldValue | undefined {
  switch (def.type) {
    case 'number': {
      const n = Number(raw.replace(/,/g, ''));
      if (!Number.isFinite(n)) {
        issues.push({ code: 'invalid_number', field: def.label, value: raw });
        return undefined;
      }
      return n;
    }
    case 'select': {
      const found = def.options.find((o) => o === raw) ?? def.options.find((o) => o.trim().toLowerCase() === raw.toLowerCase());
      if (!found) {
        issues.push({ code: 'invalid_option', field: def.label, value: raw });
        return undefined;
      }
      return found;
    }
    case 'multiselect': {
      const tokens = splitList(raw);
      const values: string[] = [];
      const invalid: string[] = [];
      for (const token of tokens) {
        const found = def.options.find((o) => o === token) ?? def.options.find((o) => o.trim().toLowerCase() === token.toLowerCase());
        if (found) values.push(found);
        else invalid.push(token);
      }
      if (invalid.length) {
        issues.push({ code: 'invalid_option', field: def.label, value: invalid.join('、') });
        return undefined;
      }
      return values;
    }
    case 'date':
    case 'text':
    default:
      return raw;
  }
}

/**
 * 把二维表格（CSV 解析结果或 Excel 首个工作表）解析成人员导入预览。
 * 第一行非空行作为表头，自动识别常见中英文表头，并按字段名称匹配自定义字段。
 */
export function parsePeopleImportTable(table: string[][], data: AppData): PeopleImportTable {
  const headerIndex = table.findIndex((row) => row.some((cell) => cell.trim() !== ''));
  if (headerIndex < 0) return { rows: [], missingName: true, unknownHeaders: [] };

  const headerRow = table[headerIndex];
  const columnMap = new Map<number, HeaderTarget>();
  const usedCore = new Set<CoreFieldKey>();
  const usedCustom = new Set<string>();
  const unknownHeaders: string[] = [];

  headerRow.forEach((cell, index) => {
    const raw = cell.trim();
    if (!raw) return;
    const target = resolveHeader(raw, data.customFields);
    if (!target) {
      unknownHeaders.push(raw);
      return;
    }
    if (target.kind === 'core') {
      if (usedCore.has(target.field)) {
        unknownHeaders.push(raw);
        return;
      }
      usedCore.add(target.field);
      columnMap.set(index, target);
    } else {
      if (usedCustom.has(target.def.id)) {
        unknownHeaders.push(raw);
        return;
      }
      usedCustom.add(target.def.id);
      columnMap.set(index, target);
    }
  });

  const nameColumn = [...columnMap.entries()].find(
    ([, target]) => target.kind === 'core' && target.field === 'name',
  )?.[0];
  if (nameColumn === undefined) return { rows: [], missingName: true, unknownHeaders };

  const existingByName = new Map<string, string>();
  for (const person of data.people) existingByName.set(normalizeNameKey(person.name), person.id);

  const rows: PeopleImportRow[] = [];
  const firstRowByName = new Map<string, number>();

  for (let i = headerIndex + 1; i < table.length; i++) {
    const cells = table[i];
    if (!cells.some((cell) => cell.trim() !== '')) continue;
    const rowNumber = i + 1;
    const cellAt = (index: number | undefined): string => (index === undefined ? '' : (cells[index] ?? '').trim());

    const issues: PeopleImportIssue[] = [];
    const name = cellAt(nameColumn);
    if (!name) issues.push({ code: 'missing_name' });

    const input: PersonInput = { name };
    const projects: ImportedProjectRef[] = [];

    for (const [index, target] of columnMap) {
      if (target.kind === 'custom') {
        const raw = cellAt(index);
        if (!raw) continue;
        const value = parseCustomValue(target.def, raw, issues);
        if (value !== undefined) {
          input.custom = { ...(input.custom ?? {}), [target.def.id]: value };
        }
        continue;
      }
      const raw = cellAt(index);
      if (!raw) continue;
      switch (target.field) {
        case 'name':
          break;
        case 'phone':
          input.phone = raw;
          break;
        case 'email':
          input.email = raw;
          break;
        case 'department':
          input.department = raw;
          break;
        case 'title':
          input.title = raw;
          break;
        case 'role':
          input.role = raw;
          break;
        case 'skills':
          input.skills = splitList(raw);
          break;
        case 'status': {
          const parsed = parseStatus(raw);
          if (parsed) input.status = parsed;
          else issues.push({ code: 'invalid_status', field: '任职状态', value: raw });
          break;
        }
        case 'projects':
          projects.push(...parseProjects(raw));
          break;
        case 'notes':
          input.notes = raw;
          break;
      }
    }

    if (name) {
      const key = normalizeNameKey(name);
      const first = firstRowByName.get(key);
      if (first !== undefined) {
        issues.push({ code: 'duplicate_in_file', row: first });
      } else {
        firstRowByName.set(key, rowNumber);
      }
    }

    const existingId = name ? existingByName.get(normalizeNameKey(name)) : undefined;
    rows.push({
      rowNumber,
      name,
      input,
      projects,
      issues,
      ...(existingId ? { existingId } : {}),
    });
  }

  return { rows, missingName: false, unknownHeaders };
}

function resolveCustomValueText(value: CustomFieldValue): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

/** 导出人员名单 CSV（无 BOM；下载时由调用方补充 BOM 以兼容 Excel） */
export function serializePeopleCsv(data: AppData, people: Person[] = data.people): string {
  const projectNameById = new Map(data.projects.map((p) => [p.id, p.name]));
  const headers = [
    '姓名',
    '电话',
    '邮箱',
    '部门',
    '岗位',
    '角色',
    '技能',
    '任职状态',
    '所属项目',
    '备注',
    ...data.customFields.map((f) => f.label),
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const person of people) {
    const projectText = person.projectRoles
      .map((r) => {
        const projectName = projectNameById.get(r.projectId) ?? r.projectId;
        return r.role ? `${projectName}:${r.role}` : projectName;
      })
      .join('; ');
    const cells = [
      person.name,
      person.phone ?? '',
      person.email ?? '',
      person.department ?? '',
      person.title ?? '',
      person.role ?? '',
      person.skills.join(', '),
      peopleStatusLabel(person.status),
      projectText,
      person.notes ?? '',
      ...data.customFields.map((f) => resolveCustomValueText(person.custom[f.id] ?? null)),
    ];
    lines.push(cells.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

/** 人员导入模板 CSV：只包含表头（含当前自定义字段） */
export function peopleImportTemplate(data: AppData): string {
  const headers = [
    '姓名',
    '电话',
    '邮箱',
    '部门',
    '岗位',
    '角色',
    '技能',
    '任职状态',
    '所属项目',
    '备注',
    ...data.customFields.map((f) => f.label),
  ];
  return headers.map(escapeCsvCell).join(',');
}

export function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** 解析 CSV 文本为二维数组，支持引号、转义引号、CRLF 与 UTF-8 BOM */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function syncMembership(draft: AppData, person: Person, now: string): void {
  for (const project of draft.projects) {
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

/**
 * 应用导入预览：只写入校验通过的行。
 * - skip：同名人员跳过，只新增；
 * - update：同名人员按非空字段覆盖更新，其余新增；
 * - 按项目名称（不区分大小写）匹配项目，不存在时自动创建。
 */
export function applyPeopleImport(
  data: AppData,
  rows: PeopleImportRow[],
  mode: PeopleImportMode,
  now: string = new Date().toISOString(),
): ApplyPeopleImportResult {
  const draft = structuredClone(data) as AppData;
  const createdProjects: string[] = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;

  const validRows = rows.filter((row) => row.issues.length === 0 && row.name.trim() !== '');
  for (const row of validRows) {
    const assignments: ProjectAssignment[] = [];
    for (const ref of row.projects) {
      let project: Project | undefined = draft.projects.find(
        (p) => normalizeNameKey(p.name) === normalizeNameKey(ref.name),
      );
      if (!project) {
        project = {
          id: createId('prj'),
          name: ref.name,
          description: '',
          status: 'active',
          memberIds: [],
          createdAt: now,
          updatedAt: now,
        };
        draft.projects.push(project);
        createdProjects.push(ref.name);
      }
      const prev = assignments.find((a) => a.projectId === project!.id);
      if (prev) {
        if (ref.role) prev.role = ref.role;
      } else {
        assignments.push({ projectId: project.id, ...(ref.role ? { role: ref.role } : {}) });
      }
    }

    const existing = row.existingId ? draft.people.find((p) => p.id === row.existingId) : undefined;
    if (existing) {
      if (mode === 'skip') {
        skipped++;
        continue;
      }
      const inp = row.input;
      if (inp.phone !== undefined) existing.phone = inp.phone;
      if (inp.email !== undefined) existing.email = inp.email;
      if (inp.department !== undefined) existing.department = inp.department;
      if (inp.title !== undefined) existing.title = inp.title;
      if (inp.role !== undefined) existing.role = inp.role;
      if (inp.skills !== undefined) existing.skills = [...inp.skills];
      if (inp.status !== undefined) existing.status = inp.status;
      if (row.projects.length > 0) existing.projectRoles = assignments;
      if (inp.notes !== undefined) existing.notes = inp.notes;
      if (inp.custom && Object.keys(inp.custom).length > 0) {
        existing.custom = { ...existing.custom, ...inp.custom };
      }
      existing.updatedAt = now;
      syncMembership(draft, existing, now);
      updated++;
      continue;
    }

    const inp = row.input;
    const person: Person = {
      id: createId('per'),
      name: row.name,
      ...(inp.phone !== undefined ? { phone: inp.phone } : {}),
      ...(inp.email !== undefined ? { email: inp.email } : {}),
      ...(inp.department !== undefined ? { department: inp.department } : {}),
      ...(inp.title !== undefined ? { title: inp.title } : {}),
      ...(inp.role !== undefined ? { role: inp.role } : {}),
      skills: inp.skills ? [...inp.skills] : [],
      status: inp.status ?? 'active',
      projectRoles: assignments,
      ...(inp.notes !== undefined ? { notes: inp.notes } : {}),
      custom: inp.custom ? { ...inp.custom } : {},
      attachmentIds: [],
      createdAt: now,
      updatedAt: now,
    };
    draft.people.push(person);
    syncMembership(draft, person, now);
    created++;
  }

  draft.updatedAt = now;
  return { data: draft, created, updated, skipped, createdProjects };
}