import { describe, expect, it } from 'vitest';
import {
  collectFacets,
  createEmptyData,
  createId,
  filterPeople,
  findPerson,
  getProjectName,
  summarizeData,
  SCHEMA_VERSION,
} from '../src';
import type { Person } from '../src';
import { makeData, makePerson, makeProject, NOW } from './helpers';

describe('createId 与 createEmptyData', () => {
  it('createId 带前缀且唯一', () => {
    const a = createId('per');
    const b = createId('per');
    expect(a.startsWith('per_')).toBe(true);
    expect(a).not.toBe(b);
  });

  it('createEmptyData 返回完整空结构', () => {
    const data = createEmptyData(NOW);
    expect(data).toEqual({
      schemaVersion: SCHEMA_VERSION,
      people: [],
      projects: [],
      customFields: [],
      attachments: [],
      updatedAt: NOW,
    });
    expect(createEmptyData().updatedAt).toBeTruthy();
  });
});

describe('filterPeople', () => {
  const people: Person[] = [
    makePerson({
      id: 'p1',
      name: '张三',
      phone: '13800000001',
      email: 'zhang@example.com',
      department: '研发',
      title: '后端工程师',
      role: 'Tech Lead',
      skills: ['Node.js', 'PostgreSQL'],
      status: 'active',
      projectRoles: [{ projectId: 'prj_a', role: '后端' }],
      notes: '负责核心服务',
    }),
    makePerson({
      id: 'p2',
      name: '李四',
      email: 'li@example.com',
      department: '设计',
      title: 'UI 设计师',
      skills: ['Figma'],
      status: 'leave',
    }),
    makePerson({
      id: 'p3',
      name: '王五',
      department: '研发',
      skills: ['React', 'node.js'],
      status: 'inactive',
      projectRoles: [{ projectId: 'prj_b' }],
    }),
  ];

  it('无条件时返回浅拷贝', () => {
    const out = filterPeople(people, {});
    expect(out).toEqual(people);
    expect(out).not.toBe(people);
    expect(filterPeople(people, { keyword: '   ' })).not.toBe(people);
  });

  it('关键词匹配姓名、电话、邮箱、部门、岗位、角色、备注、技能（忽略大小写）', () => {
    expect(filterPeople(people, { keyword: '张' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { keyword: '1380000' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { keyword: 'ZHANG@' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { keyword: '设计' }).map((p) => p.id)).toEqual(['p2']);
    expect(filterPeople(people, { keyword: 'tech lead' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { keyword: '核心服务' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { keyword: 'postgresql' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { keyword: '不存在' })).toEqual([]);
  });

  it('按部门、状态、项目、技能筛选及组合', () => {
    expect(filterPeople(people, { department: '研发' }).map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(filterPeople(people, { status: 'leave' }).map((p) => p.id)).toEqual(['p2']);
    expect(filterPeople(people, { projectId: 'prj_a' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { projectId: 'prj_b' }).map((p) => p.id)).toEqual(['p3']);
    expect(filterPeople(people, { skill: 'NODE.JS' }).map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(filterPeople(people, { department: '研发', status: 'active' }).map((p) => p.id)).toEqual(['p1']);
    expect(filterPeople(people, { department: '研发', projectId: 'prj_b', skill: 'react' }).map((p) => p.id)).toEqual([
      'p3',
    ]);
    expect(filterPeople(people, { department: '设计', skill: 'React' })).toEqual([]);
  });

  it('性能：10000 条人员数据组合筛选 ≤ 200ms', () => {
    const departments = ['研发', '设计', '产品', '市场', '运营'];
    const statuses = ['active', 'leave', 'inactive'];
    const huge: Person[] = Array.from({ length: 10_000 }, (_, i) =>
      makePerson({
        id: `perf_${i}`,
        name: `员工${i}`,
        email: `user${i}@example.com`,
        department: departments[i % departments.length],
        title: i % 2 === 0 ? '工程师' : '专员',
        skills: [`技能${i % 50}`, i % 7 === 0 ? 'TypeScript' : '沟通'],
        status: statuses[i % statuses.length],
        notes: i % 100 === 0 ? '重点培养对象' : undefined,
        projectRoles: i % 3 === 0 ? [{ projectId: 'prj_perf', role: '成员' }] : [],
      }),
    );

    // 预热
    filterPeople(huge, { keyword: '员工99' });

    const t0 = performance.now();
    const byKeyword = filterPeople(huge, { keyword: 'TypeScript' });
    const t1 = performance.now();
    const combined = filterPeople(huge, {
      keyword: '工程师',
      department: '研发',
      status: 'active',
      projectId: 'prj_perf',
    });
    const t2 = performance.now();

    expect(t1 - t0).toBeLessThan(200);
    expect(t2 - t1).toBeLessThan(200);
    // 每 7 人一个 TypeScript（0,7,14,...）
    expect(byKeyword.length).toBe(Math.ceil(10_000 / 7));
    expect(combined.length).toBeGreaterThan(0);
    expect(combined.every((p) => p.department === '研发' && p.status === 'active')).toBe(true);
  });
});

describe('汇总与分面', () => {
  const people = [
    makePerson({ name: 'A', department: '研发', status: 'active', skills: ['TS', 'Go'] }),
    makePerson({ name: 'B', department: '研发', status: 'active', skills: ['TS'] }),
    makePerson({ name: 'C', department: '', status: 'inactive', skills: [' ', '设计'] }),
    makePerson({ name: 'D', status: '', skills: [] }),
  ];

  it('summarizeData 统计人数、状态、部门、项目、资料与字段', () => {
    const data = makeData({
      people,
      projects: [makeProject({ name: 'P1' }), makeProject({ name: 'P2' })],
      customFields: [{ id: 'f1', label: '职级', type: 'text', options: [] }],
      attachments: [
        { id: 'a1', name: 'a.pdf', mime: 'application/pdf', size: 10, uploadedAt: NOW, parsed: true },
      ],
    });
    const stats = summarizeData(data);
    expect(stats.totalPeople).toBe(4);
    expect(stats.byStatus).toEqual({ active: 3, inactive: 1 });
    expect(stats.byDepartment).toEqual({ 研发: 2, 未填写: 2 });
    expect(stats.totalProjects).toBe(2);
    expect(stats.totalAttachments).toBe(1);
    expect(stats.totalCustomFields).toBe(1);
  });

  it('collectFacets 去重并排序', () => {
    const facets = collectFacets(people);
    expect(facets.departments).toEqual(['研发']);
    expect(facets.statuses).toEqual(['active', 'inactive']);
    expect([...facets.skills].sort()).toEqual(['Go', 'TS', '设计']);
  });
});

describe('查找辅助', () => {
  const data = makeData({
    people: [
      makePerson({ id: 'p1', name: 'Alice Wang' }),
      makePerson({ id: 'p2', name: 'Bob' }),
      makePerson({ id: 'p3', name: 'alice chen' }),
    ],
    projects: [makeProject({ id: 'prj_1', name: '问项' })],
  });

  it('getProjectName 找到返回名称，否则回退 id', () => {
    expect(getProjectName(data, 'prj_1')).toBe('问项');
    expect(getProjectName(data, 'missing')).toBe('missing');
  });

  it('findPerson 支持 id、精确姓名（忽略大小写）、部分匹配与空串', () => {
    expect(findPerson(data, 'p2')?.name).toBe('Bob');
    expect(findPerson(data, 'BOB')?.id).toBe('p2');
    expect(findPerson(data, 'alice')?.id).toBe('p1');
    expect(findPerson(data, 'chen')?.id).toBe('p3');
    expect(findPerson(data, '')).toBeUndefined();
    expect(findPerson(data, '   ')).toBeUndefined();
    expect(findPerson(data, 'nobody')).toBeUndefined();
  });
});