import type { AppData, CustomFieldDef, Person, Project } from '../src/types';
import { createEmptyData, SCHEMA_VERSION } from '../src/types';

export const NOW = '2026-01-01T00:00:00.000Z';

let seq = 0;

export function makePerson(o: Partial<Person> & { name: string }): Person {
  seq++;
  return {
    id: o.id ?? `per_test_${seq}`,
    name: o.name,
    phone: o.phone,
    email: o.email,
    department: o.department,
    title: o.title,
    role: o.role,
    skills: o.skills ?? [],
    status: o.status ?? 'active',
    projectRoles: o.projectRoles ?? [],
    notes: o.notes,
    custom: o.custom ?? {},
    attachmentIds: o.attachmentIds ?? [],
    createdAt: o.createdAt ?? NOW,
    updatedAt: o.updatedAt ?? NOW,
  };
}

export function makeProject(o: Partial<Project> & { name: string }): Project {
  seq++;
  return {
    id: o.id ?? `prj_test_${seq}`,
    name: o.name,
    description: o.description ?? '',
    status: o.status ?? 'active',
    memberIds: o.memberIds ?? [],
    createdAt: o.createdAt ?? NOW,
    updatedAt: o.updatedAt ?? NOW,
  };
}

export function makeField(o: Partial<CustomFieldDef> & { label: string }): CustomFieldDef {
  seq++;
  return {
    id: o.id ?? `fld_test_${seq}`,
    label: o.label,
    type: o.type ?? 'text',
    options: o.options ?? [],
  };
}

export function makeData(patch: Partial<AppData> = {}): AppData {
  return {
    ...createEmptyData(NOW),
    schemaVersion: SCHEMA_VERSION,
    ...patch,
  };
}