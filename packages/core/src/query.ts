import type { AppData, Person } from './types';

export interface PeopleFilter {
  keyword?: string;
  department?: string;
  status?: string;
  projectId?: string;
  skill?: string;
}

export interface OverviewStats {
  totalPeople: number;
  byStatus: Record<string, number>;
  byDepartment: Record<string, number>;
  totalProjects: number;
  totalAttachments: number;
  totalCustomFields: number;
}

export interface FacetValues {
  departments: string[];
  statuses: string[];
  skills: string[];
}

function personHaystack(p: Person): string {
  return [p.name, p.phone, p.email, p.department, p.title, p.role, p.notes, ...p.skills]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join('\n')
    .toLowerCase();
}

export function filterPeople(people: Person[], filter: PeopleFilter): Person[] {
  const keyword = filter.keyword?.trim().toLowerCase() ?? '';
  const department = filter.department?.trim() ?? '';
  const status = filter.status?.trim() ?? '';
  const projectId = filter.projectId?.trim() ?? '';
  const skill = filter.skill?.trim().toLowerCase() ?? '';
  if (!keyword && !department && !status && !projectId && !skill) return people.slice();

  const out: Person[] = [];
  for (const p of people) {
    if (department && p.department !== department) continue;
    if (status && p.status !== status) continue;
    if (projectId && !p.projectRoles.some((r) => r.projectId === projectId)) continue;
    if (skill && !p.skills.some((s) => s.toLowerCase() === skill)) continue;
    if (keyword && !personHaystack(p).includes(keyword)) continue;
    out.push(p);
  }
  return out;
}

export function summarizeData(data: AppData): OverviewStats {
  const byStatus: Record<string, number> = {};
  const byDepartment: Record<string, number> = {};
  for (const p of data.people) {
    const st = p.status || 'active';
    byStatus[st] = (byStatus[st] ?? 0) + 1;
    const dep = p.department?.trim() || '未填写';
    byDepartment[dep] = (byDepartment[dep] ?? 0) + 1;
  }
  return {
    totalPeople: data.people.length,
    byStatus,
    byDepartment,
    totalProjects: data.projects.length,
    totalAttachments: data.attachments.length,
    totalCustomFields: data.customFields.length,
  };
}

export function collectFacets(people: Person[]): FacetValues {
  const departments = new Set<string>();
  const statuses = new Set<string>();
  const skills = new Set<string>();
  for (const p of people) {
    if (p.department?.trim()) departments.add(p.department.trim());
    if (p.status) statuses.add(p.status);
    for (const s of p.skills) if (s.trim()) skills.add(s.trim());
  }
  return {
    departments: [...departments].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    statuses: [...statuses],
    skills: [...skills].sort((a, b) => a.localeCompare(b, 'zh-CN')),
  };
}

export function getProjectName(data: Pick<AppData, 'projects'>, projectId: string): string {
  return data.projects.find((p) => p.id === projectId)?.name ?? projectId;
}

export function findPerson(data: AppData, idOrName: string): Person | undefined {
  const q = idOrName.trim();
  if (!q) return undefined;
  const byId = data.people.find((p) => p.id === q);
  if (byId) return byId;
  const lower = q.toLowerCase();
  return (
    data.people.find((p) => p.name.trim().toLowerCase() === lower) ??
    data.people.find((p) => p.name.toLowerCase().includes(lower))
  );
}