import { createId } from './id';
import type {
  AppData,
  CustomFieldDef,
  CustomFieldValue,
  Draft,
  DraftItem,
  ExtractionPerson,
  ExtractionResult,
  Person,
  PersonInput,
  PersonStatus,
  Project,
  ProjectAssignment,
} from './types';

export const PENDING_PROJECT_PREFIX = 'pending:';

const STATUS_MAP: Record<string, PersonStatus> = {
  在职: 'active',
  active: 'active',
  正式: 'active',
  正常: 'active',
  休假: 'leave',
  leave: 'leave',
  请假: 'leave',
  离职: 'inactive',
  inactive: 'inactive',
  resigned: 'inactive',
  已离职: 'inactive',
};

export function normalizeStatus(raw: unknown): PersonStatus {
  if (typeof raw !== 'string') return 'active';
  const key = raw.trim().toLowerCase();
  return STATUS_MAP[key] ?? STATUS_MAP[raw.trim()] ?? 'active';
}

export function statusLabel(status: string): string {
  if (status === 'active') return '在职';
  if (status === 'leave') return '休假';
  if (status === 'inactive') return '离职';
  return status;
}

export function cleanSkills(input: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(input)) list = input.map((s) => String(s).trim());
  else if (typeof input === 'string') list = input.split(/[,，、;；\n]/).map((s) => s.trim());
  return [...new Set(list.filter(Boolean))];
}

export function personToInput(p: Person): PersonInput {
  return {
    name: p.name,
    phone: p.phone,
    email: p.email,
    department: p.department,
    title: p.title,
    role: p.role,
    skills: [...p.skills],
    status: p.status,
    projectRoles: p.projectRoles.map((r) => ({ ...r })),
    notes: p.notes,
    custom: { ...p.custom },
  };
}

function mapCustom(extracted: Record<string, unknown> | undefined, defs: CustomFieldDef[]): Record<string, CustomFieldValue> {
  const out: Record<string, CustomFieldValue> = {};
  if (!extracted || typeof extracted !== 'object') return out;
  const entries = Object.entries(extracted);
  for (const def of defs) {
    const match = entries.find(([k]) => k === def.id || k.trim() === def.label || k.trim() === def.label.trim());
    if (!match) continue;
    const raw = match[1];
    if (raw === undefined || raw === null || raw === '') continue;
    if (def.type === 'number') {
      const n = Number(raw);
      if (!Number.isNaN(n)) out[def.id] = n;
    } else if (def.type === 'multiselect') {
      out[def.id] = cleanSkills(raw);
    } else {
      out[def.id] = Array.isArray(raw) ? raw.map(String).join('、') : String(raw).trim();
    }
  }
  return out;
}

function resolveAssignments(
  raw: ExtractionPerson['projects'],
  data: Pick<AppData, 'projects'>,
  projectsToCreate: Set<string>,
): ProjectAssignment[] {
  const out: ProjectAssignment[] = [];
  for (const item of raw ?? []) {
    const name = (typeof item === 'string' ? item : item?.name ?? '').trim();
    if (!name) continue;
    const existing = data.projects.find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
    let projectId: string;
    if (existing) projectId = existing.id;
    else {
      projectsToCreate.add(name);
      projectId = PENDING_PROJECT_PREFIX + name;
    }
    const role = typeof item === 'object' && item?.role ? item.role.trim() : undefined;
    const prev = out.find((r) => r.projectId === projectId);
    if (prev) {
      if (role) prev.role = role;
    } else {
      out.push(role ? { projectId, role } : { projectId });
    }
  }
  return out;
}

function mergeAssignments(base: ProjectAssignment[], extra: ProjectAssignment[]): ProjectAssignment[] {
  const out = base.map((r) => ({ ...r }));
  for (const r of extra) {
    const prev = out.find((x) => x.projectId === r.projectId);
    if (prev) {
      if (r.role) prev.role = r.role;
    } else out.push({ ...r });
  }
  return out;
}

function assignOptional(target: PersonInput, key: 'phone' | 'email' | 'department' | 'title' | 'role' | 'notes', value: unknown): void {
  if (typeof value === 'string' && value.trim()) target[key] = value.trim();
}

/**
 * 把 AI 抽取结果整理成「录入草稿」：与现有人员匹配（按 id 或姓名），
 * 生成新增/更新条目与字段级前后对照，不直接修改数据。
 */
export function buildDraftFromExtraction(
  extraction: ExtractionResult,
  data: AppData,
  opts: { attachmentIds?: string[]; source?: 'files' | 'text'; now?: string } = {},
): Draft {
  const now = opts.now ?? new Date().toISOString();
  const projectsToCreate = new Set<string>();
  const items: DraftItem[] = [];
  const seenPersonIds = new Set<string>();
  const seenNewNames = new Set<string>();
  const pendingNames = new Map<string, string>(); // 草稿内新建人员的临时 id（用于同人合并）

  for (const raw of extraction.people ?? []) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) continue;
    const name = raw.name.trim();

    let existing: Person | undefined;
    if (raw.id) existing = data.people.find((p) => p.id === raw.id);
    if (!existing) {
      // 草稿内新建过同名人员：并入那一条
      const tmpId = pendingNames.get(name.toLowerCase());
      if (tmpId) {
        existing = data.people.find((p) => p.id === tmpId);
      }
    }
    if (!existing) {
      existing = data.people.find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
    }

    const provided: PersonInput = { name };
    assignOptional(provided, 'phone', raw.phone);
    assignOptional(provided, 'email', raw.email);
    assignOptional(provided, 'department', raw.department);
    assignOptional(provided, 'title', raw.title);
    assignOptional(provided, 'role', raw.role);
    assignOptional(provided, 'notes', raw.notes);
    const skills = cleanSkills(raw.skills);
    if (skills.length) provided.skills = skills;
    if (raw.status) provided.status = normalizeStatus(raw.status);
    const custom = mapCustom(raw.custom, data.customFields);
    if (Object.keys(custom).length) provided.custom = custom;
    const assignments = resolveAssignments(raw.projects, data, projectsToCreate);
    if (assignments.length) provided.projectRoles = assignments;

    if (existing) {
      if (seenPersonIds.has(existing.id)) continue;
      seenPersonIds.add(existing.id);
      const before = personToInput(existing);
      const after: PersonInput = {
        ...before,
        name,
        skills: [...(before.skills ?? [])],
        projectRoles: before.projectRoles ? before.projectRoles.map((r) => ({ ...r })) : [],
        custom: { ...(before.custom ?? {}) },
      };
      for (const key of ['phone', 'email', 'department', 'title', 'role', 'notes'] as const) {
        if (provided[key]) after[key] = provided[key];
      }
      if (provided.status) after.status = provided.status;
      if (provided.skills?.length) after.skills = [...new Set([...(after.skills ?? []), ...provided.skills])];
      if (provided.projectRoles?.length) after.projectRoles = mergeAssignments(after.projectRoles ?? [], provided.projectRoles);
      if (provided.custom) after.custom = { ...(after.custom ?? {}), ...provided.custom };

      const changed = JSON.stringify(before) !== JSON.stringify(after);
      if (!changed) continue;
      items.push({
        id: createId('dft'),
        kind: 'update',
        personId: existing.id,
        personName: existing.name,
        before,
        after,
        matchedBy: raw.id && raw.id === existing.id ? 'id' : 'name',
      });
    } else {
      const lower = name.toLowerCase();
      if (seenNewNames.has(lower)) continue;
      seenNewNames.add(lower);
      const after: PersonInput = {
        name,
        skills: provided.skills ?? [],
        status: provided.status ?? 'active',
        projectRoles: provided.projectRoles ?? [],
        custom: provided.custom ?? {},
        phone: provided.phone,
        email: provided.email,
        department: provided.department,
        title: provided.title,
        role: provided.role,
        notes: provided.notes,
      };
      items.push({
        id: createId('dft'),
        kind: 'create',
        personName: name,
        after,
        warnings: raw.action === 'update' ? ['no_match_for_update'] : undefined,
      });
    }
  }

  // 只保留仍被条目引用的待建项目
  const referenced = new Set<string>();
  for (const it of items) {
    for (const r of it.after.projectRoles ?? []) {
      if (r.projectId.startsWith(PENDING_PROJECT_PREFIX)) referenced.add(r.projectId.slice(PENDING_PROJECT_PREFIX.length));
    }
  }
  for (const name of [...projectsToCreate]) if (!referenced.has(name)) projectsToCreate.delete(name);

  return {
    id: createId('draft'),
    createdAt: now,
    source: opts.source ?? 'files',
    attachmentIds: opts.attachmentIds ?? [],
    summary: extraction.summary?.trim() || `识别到 ${items.length} 条人员信息`,
    items,
    projectsToCreate: [...projectsToCreate],
    status: 'pending',
  };
}

export interface ApplyDraftResult {
  data: AppData;
  applied: number;
}

/** 将草稿中选中的条目写入数据，返回新的数据对象（不修改入参）。 */
export function applyDraft(
  data: AppData,
  draft: Draft,
  selectedItemIds: Iterable<string>,
  now: string = new Date().toISOString(),
): ApplyDraftResult {
  const selected = new Set(selectedItemIds);
  const items = draft.items.filter((it) => selected.has(it.id));
  if (!items.length) return { data, applied: 0 };

  const next = structuredClone(data) as AppData;
  const pendingNeeded = new Set<string>();
  for (const it of items) {
    for (const r of it.after.projectRoles ?? []) {
      if (r.projectId.startsWith(PENDING_PROJECT_PREFIX)) pendingNeeded.add(r.projectId.slice(PENDING_PROJECT_PREFIX.length));
    }
  }
  const idMap = new Map<string, string>();
  for (const name of pendingNeeded) {
    let proj: Project | undefined = next.projects.find((p) => p.name === name);
    if (!proj) {
      proj = { id: createId('prj'), name, description: '', status: 'active', memberIds: [], createdAt: now, updatedAt: now };
      next.projects.push(proj);
    }
    idMap.set(PENDING_PROJECT_PREFIX + name, proj.id);
  }

  let applied = 0;
  for (const it of items) {
    const projectRoles: ProjectAssignment[] = (it.after.projectRoles ?? []).map((r) => ({
      ...r,
      projectId: idMap.get(r.projectId) ?? r.projectId,
    }));

    if (it.kind === 'create') {
      const person: Person = {
        id: createId('per'),
        name: it.after.name,
        phone: it.after.phone,
        email: it.after.email,
        department: it.after.department,
        title: it.after.title,
        role: it.after.role,
        skills: it.after.skills ?? [],
        status: it.after.status ?? 'active',
        projectRoles,
        notes: it.after.notes,
        custom: it.after.custom ?? {},
        attachmentIds: [...new Set(draft.attachmentIds)],
        createdAt: now,
        updatedAt: now,
      };
      next.people.push(person);
      applied++;
      for (const r of projectRoles) {
        const proj = next.projects.find((p) => p.id === r.projectId);
        if (proj && !proj.memberIds.includes(person.id)) proj.memberIds.push(person.id);
      }
    } else {
      const person = next.people.find((p) => p.id === it.personId);
      if (!person) continue;
      const after = it.after;
      if (after.name) person.name = after.name;
      person.phone = after.phone;
      person.email = after.email;
      person.department = after.department;
      person.title = after.title;
      person.role = after.role;
      person.notes = after.notes;
      if (after.skills) person.skills = [...new Set(after.skills)];
      if (after.status) person.status = after.status;
      person.projectRoles = projectRoles;
      person.custom = { ...person.custom, ...(after.custom ?? {}) };
      person.attachmentIds = [...new Set([...person.attachmentIds, ...draft.attachmentIds])];
      person.updatedAt = now;
      applied++;
      for (const r of projectRoles) {
        const proj = next.projects.find((p) => p.id === r.projectId);
        if (proj && !proj.memberIds.includes(person.id)) proj.memberIds.push(person.id);
      }
    }
  }
  next.updatedAt = now;
  return { data: next, applied };
}

export interface FieldDiff {
  field: string;
  label: string;
  from: string;
  to: string;
}

function formatCustomValue(value: CustomFieldValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.join('、');
  return String(value);
}

function formatAssignments(data: Pick<AppData, 'projects'>, assignments: ProjectAssignment[] | undefined): string {
  return (assignments ?? [])
    .map((r) => {
      let name: string;
      if (r.projectId.startsWith(PENDING_PROJECT_PREFIX)) name = r.projectId.slice(PENDING_PROJECT_PREFIX.length);
      else name = data.projects.find((p) => p.id === r.projectId)?.name ?? r.projectId;
      return r.role ? `${name}（${r.role}）` : name;
    })
    .join('、');
}

/** 生成人员录入条目的字段级差异，用于草稿确认界面展示。 */
export function diffPersonInputs(
  before: PersonInput | undefined,
  after: PersonInput,
  data: Pick<AppData, 'projects' | 'customFields'>,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const scalar: Array<[keyof PersonInput, string]> = [
    ['name', '姓名'],
    ['phone', '电话'],
    ['email', '邮箱'],
    ['department', '部门'],
    ['title', '岗位'],
    ['role', '角色'],
  ];
  for (const [field, label] of scalar) {
    const from = String(before?.[field] ?? '');
    const to = String(after[field] ?? '');
    if (from !== to) diffs.push({ field, label, from, to });
  }
  const fromSkills = (before?.skills ?? []).join('、');
  const toSkills = (after.skills ?? []).join('、');
  if (fromSkills !== toSkills) diffs.push({ field: 'skills', label: '技能标签', from: fromSkills, to: toSkills });

  const fromStatus = before?.status ? statusLabel(before.status) : '';
  const toStatus = after.status ? statusLabel(after.status) : '';
  if (fromStatus !== toStatus) diffs.push({ field: 'status', label: '任职状态', from: fromStatus, to: toStatus });

  const fromProjects = formatAssignments(data, before?.projectRoles);
  const toProjects = formatAssignments(data, after.projectRoles);
  if (fromProjects !== toProjects) diffs.push({ field: 'projectRoles', label: '所属项目', from: fromProjects, to: toProjects });

  const fromNotes = before?.notes ?? '';
  const toNotes = after.notes ?? '';
  if (fromNotes !== toNotes) diffs.push({ field: 'notes', label: '备注', from: fromNotes, to: toNotes });

  for (const def of data.customFields) {
    const from = formatCustomValue(before?.custom?.[def.id]);
    const to = formatCustomValue(after.custom?.[def.id]);
    if (from !== to) diffs.push({ field: `custom.${def.id}`, label: `自定义字段 · ${def.label}`, from, to });
  }
  return diffs;
}

export interface DataDiff {
  peopleAdded: string[];
  peopleRemoved: string[];
  peopleChanged: string[];
  projectsAdded: string[];
  projectsRemoved: string[];
  projectsChanged: string[];
  attachmentsAdded: string[];
  attachmentsRemoved: string[];
}

/** 比较两份数据，用于同步冲突时向用户展示差异概览。 */
export function diffAppData(local: AppData, remote: AppData): DataDiff {
  const diff: DataDiff = {
    peopleAdded: [],
    peopleRemoved: [],
    peopleChanged: [],
    projectsAdded: [],
    projectsRemoved: [],
    projectsChanged: [],
    attachmentsAdded: [],
    attachmentsRemoved: [],
  };
  const localPeople = new Map(local.people.map((p) => [p.id, p]));
  const remotePeople = new Map(remote.people.map((p) => [p.id, p]));
  for (const [id, p] of remotePeople) {
    const mine = localPeople.get(id);
    if (!mine) diff.peopleAdded.push(p.name);
    else if (JSON.stringify(mine) !== JSON.stringify(p)) diff.peopleChanged.push(p.name);
  }
  for (const [id, p] of localPeople) if (!remotePeople.has(id)) diff.peopleRemoved.push(p.name);

  const localProjects = new Map(local.projects.map((p) => [p.id, p]));
  const remoteProjects = new Map(remote.projects.map((p) => [p.id, p]));
  for (const [id, p] of remoteProjects) {
    const mine = localProjects.get(id);
    if (!mine) diff.projectsAdded.push(p.name);
    else if (JSON.stringify(mine) !== JSON.stringify(p)) diff.projectsChanged.push(p.name);
  }
  for (const [id, p] of localProjects) if (!remoteProjects.has(id)) diff.projectsRemoved.push(p.name);

  const localAtt = new Map(local.attachments.map((a) => [a.id, a]));
  const remoteAtt = new Map(remote.attachments.map((a) => [a.id, a]));
  for (const [id, a] of remoteAtt) if (!localAtt.has(id)) diff.attachmentsAdded.push(a.name);
  for (const [id, a] of localAtt) if (!remoteAtt.has(id)) diff.attachmentsRemoved.push(a.name);
  return diff;
}