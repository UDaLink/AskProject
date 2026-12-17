import { describe, expect, it } from 'vitest';
import {
  applyDraft,
  buildDraftFromExtraction,
  cleanSkills,
  diffAppData,
  diffPersonInputs,
  normalizeStatus,
  PENDING_PROJECT_PREFIX,
  personToInput,
  statusLabel,
} from '../src';
import type { AppData, Draft, DraftItem, ExtractionResult, PersonInput } from '../src';
import { makeData, makeField, makePerson, makeProject, NOW } from './helpers';

function fixture(): AppData {
  return makeData({
    people: [makePerson({ id: 'p1', name: '张三', department: '研发', skills: ['Node.js'] })],
    projects: [makeProject({ id: 'prj1', name: '官网改版' })],
    customFields: [
      makeField({ id: 'f1', label: '职级', type: 'text' }),
      makeField({ id: 'f2', label: '技能评分', type: 'number' }),
      makeField({ id: 'f3', label: '证书', type: 'multiselect', options: ['AWS', 'CKA'] }),
    ],
  });
}

describe('字段工具函数', () => {
  it('normalizeStatus 映射中文与英文状态，未知值默认在职', () => {
    expect(normalizeStatus('在职')).toBe('active');
    expect(normalizeStatus('Active')).toBe('active');
    expect(normalizeStatus('正式')).toBe('active');
    expect(normalizeStatus('休假')).toBe('leave');
    expect(normalizeStatus(' leave ')).toBe('leave');
    expect(normalizeStatus('离职')).toBe('inactive');
    expect(normalizeStatus('resigned')).toBe('inactive');
    expect(normalizeStatus('试用')).toBe('active');
    expect(normalizeStatus(123)).toBe('active');
    expect(normalizeStatus(undefined)).toBe('active');
  });

  it('statusLabel 返回中文标签，未知值原样返回', () => {
    expect(statusLabel('active')).toBe('在职');
    expect(statusLabel('leave')).toBe('休假');
    expect(statusLabel('inactive')).toBe('离职');
    expect(statusLabel('intern')).toBe('intern');
  });

  it('cleanSkills 支持数组与分隔字符串并去重去空', () => {
    expect(cleanSkills([' a ', 'a', '', 'b'])).toEqual(['a', 'b']);
    expect(cleanSkills('Go, Rust，TypeScript、SQL；Docker\nK8s')).toEqual([
      'Go',
      'Rust',
      'TypeScript',
      'SQL',
      'Docker',
      'K8s',
    ]);
    expect(cleanSkills(undefined)).toEqual([]);
    expect(cleanSkills(42)).toEqual([]);
    expect(cleanSkills(['', '  '])).toEqual([]);
  });

  it('personToInput 生成深拷贝输入', () => {
    const p = makePerson({
      name: '甲',
      skills: ['A'],
      projectRoles: [{ projectId: 'prj1', role: 'PM' }],
      custom: { f1: 'x' },
    });
    const input = personToInput(p);
    input.skills?.push('B');
    if (input.projectRoles?.[0]) input.projectRoles[0].role = 'changed';
    if (input.custom) input.custom.f1 = 'y';
    expect(p.skills).toEqual(['A']);
    expect(p.projectRoles[0].role).toBe('PM');
    expect(p.custom.f1).toBe('x');
  });
});

describe('buildDraftFromExtraction', () => {
  it('匹配已有人员生成更新条目、新建条目、待建项目与自定义字段', () => {
    const data = fixture();
    data.people.push(makePerson({ id: 'p9', name: '李四', email: 'old@example.com' }));

    const rawExtraction = {
      summary: '  一份简历  ',
      people: [
        {
          name: '张三',
          department: '研发',
          skills: ['Node.js', 'React'],
          phone: '13900000000',
          status: '在职',
          custom: { 职级: 'P6', 技能评分: '88', 证书: ['AWS', 'CKA'], 不存在: '忽略' },
          projects: [
            { name: '官网改版', role: '前端' },
            { name: '新项目', role: '负责人' },
            { name: '新项目', role: 'PM' },
            '官网改版',
          ],
        },
        { id: 'p1', name: '张三', title: '架构师' },
        {
          name: '王五',
          email: 'wang@example.com',
          skills: 'Go，Rust',
          status: '离职',
          action: 'update',
          projects: [{ name: '另一个新项目', role: '开发' }],
        },
        { name: '王五', phone: '13700000000' },
        { name: '  ' },
        { name: 42 },
        null,
        { name: '赵六', projects: ['官网改版'] },
      ],
    };
    const draft = buildDraftFromExtraction(rawExtraction as unknown as ExtractionResult, data, {
      attachmentIds: ['att1'],
      source: 'files',
      now: NOW,
    });

    expect(draft.createdAt).toBe(NOW);
    expect(draft.summary).toBe('一份简历');
    expect(draft.source).toBe('files');
    expect(draft.attachmentIds).toEqual(['att1']);
    expect(draft.status).toBe('pending');

    // 张三更新（重复项被跳过）
    const zhang = draft.items.find((i) => i.personId === 'p1')!;
    expect(zhang.kind).toBe('update');
    expect(zhang.matchedBy).toBe('name');
    expect(zhang.before?.department).toBe('研发');
    expect(zhang.after.phone).toBe('13900000000');
    expect(zhang.after.skills).toEqual(['Node.js', 'React']);
    expect(zhang.after.status).toBe('active');
    expect(zhang.after.custom).toEqual({ f1: 'P6', f2: 88, f3: ['AWS', 'CKA'] });
    expect(zhang.after.projectRoles).toEqual([
      { projectId: 'prj1', role: '前端' },
      { projectId: `${PENDING_PROJECT_PREFIX}新项目`, role: 'PM' },
    ]);
    expect(zhang.warnings).toBeUndefined();

    // 王五：action=update 但未匹配到已有人员 → 作为新增并带警告
    const wangItems = draft.items.filter((i) => i.personName === '王五');
    expect(wangItems).toHaveLength(1);
    expect(wangItems[0].kind).toBe('create');
    expect(wangItems[0].warnings).toEqual(['no_match_for_update']);
    expect(wangItems[0].after.skills).toEqual(['Go', 'Rust']);
    expect(wangItems[0].after.status).toBe('inactive');
    expect(wangItems[0].after.projectRoles).toEqual([
      { projectId: `${PENDING_PROJECT_PREFIX}另一个新项目`, role: '开发' },
    ]);

    // 赵六：直接关联已有项目
    const zhao = draft.items.find((i) => i.personName === '赵六')!;
    expect(zhao.kind).toBe('create');
    expect(zhao.after.projectRoles).toEqual([{ projectId: 'prj1' }]);
    expect(zhao.after.status).toBe('active');
    expect(zhao.after.skills).toEqual([]);
    expect(zhao.after.custom).toEqual({});

    expect(draft.items).toHaveLength(3);
    expect(draft.projectsToCreate.sort()).toEqual(['另一个新项目', '新项目'].sort());
  });

  it('按 id 匹配已有人员，未产生变化时不生成条目', () => {
    const data = fixture();
    const draft = buildDraftFromExtraction(
      {
        people: [
          { id: 'p1', name: '张三', department: '研发' },
          { id: 'unknown', name: '新来的', title: '实习生' },
        ],
      },
      data,
      { source: 'text' },
    );
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0].kind).toBe('create');
    expect(draft.items[0].personName).toBe('新来的');
    expect(draft.summary).toBe('识别到 1 条人员信息');
    expect(draft.source).toBe('text');
    expect(draft.attachmentIds).toEqual([]);
  });

  it('按 id 精准匹配并更新姓名、合并自定义字段与项目', () => {
    const data = fixture();
    data.people[0] = {
      ...data.people[0],
      custom: { f1: 'P5', f3: ['AWS'] },
      projectRoles: [{ projectId: 'prj1', role: '后端' }],
    };
    const draft = buildDraftFromExtraction(
      {
        people: [
          {
            id: 'p1',
            name: '张三丰',
            notes: '新备注',
            custom: { 职级: 'P7', 证书: 'CKA、AWS' },
            projects: [{ name: '官网改版', role: '架构师' }],
          },
        ],
      },
      data,
    );
    expect(draft.items).toHaveLength(1);
    const item = draft.items[0];
    expect(item.kind).toBe('update');
    expect(item.matchedBy).toBe('id');
    expect(item.personName).toBe('张三');
    expect(item.after.name).toBe('张三丰');
    expect(item.after.notes).toBe('新备注');
    expect(item.after.custom).toEqual({ f1: 'P7', f3: ['CKA', 'AWS'] });
    expect(item.after.projectRoles).toEqual([{ projectId: 'prj1', role: '架构师' }]);
    expect(draft.projectsToCreate).toEqual([]);
  });

  it('未被任何条目引用的待建项目会被清理', () => {
    const data = fixture();
    const draft = buildDraftFromExtraction(
      {
        people: [
          { name: '张三', notes: '补充备注', projects: [{ name: '临时项目' }] },
          { id: 'p1', name: '张三', projects: [{ name: '孤立项目' }] },
        ],
      },
      data,
    );
    expect(draft.items).toHaveLength(1);
    expect(draft.projectsToCreate).toEqual(['临时项目']);
  });

  it('空抽取结果返回空草稿', () => {
    const draft = buildDraftFromExtraction({ people: [] }, fixture());
    expect(draft.items).toEqual([]);
    expect(draft.summary).toBe('识别到 0 条人员信息');
  });
});

function draftWith(items: DraftItem[], attachmentIds: string[] = []): Draft {
  return {
    id: 'draft_1',
    createdAt: NOW,
    source: 'files',
    attachmentIds,
    summary: '测试草稿',
    items,
    projectsToCreate: ['新项目'],
    status: 'pending',
  };
}

describe('applyDraft', () => {
  it('未选中任何条目时原样返回数据', () => {
    const data = fixture();
    const draft = draftWith([
      { id: 'i1', kind: 'create', personName: '新同学', after: { name: '新同学' } },
    ]);
    const res = applyDraft(data, draft, []);
    expect(res.applied).toBe(0);
    expect(res.data).toBe(data);
  });

  it('应用新增与更新：创建待建项目、回填 projectId、关联成员与附件', () => {
    const data = fixture();
    const afterUpdate: PersonInput = {
      name: '张三',
      department: '产品',
      phone: '139',
      email: undefined,
      title: undefined,
      role: 'Lead',
      notes: '负责人',
      skills: ['Node.js', 'React', 'React'],
      status: 'leave',
      projectRoles: [
        { projectId: 'prj1', role: '架构师' },
        { projectId: `${PENDING_PROJECT_PREFIX}新项目` },
      ],
      custom: { f1: 'P7' },
    };
    const draft = draftWith(
      [
        {
          id: 'i-update',
          kind: 'update',
          personId: 'p1',
          personName: '张三',
          before: personToInput(data.people[0]),
          after: afterUpdate,
        },
        {
          id: 'i-create',
          kind: 'create',
          personName: '李四',
          after: {
            name: '李四',
            email: 'li@example.com',
            skills: ['Go'],
            status: 'active',
            projectRoles: [
              { projectId: `${PENDING_PROJECT_PREFIX}新项目`, role: '负责人' },
              { projectId: 'prj1' },
            ],
            custom: {},
          },
        },
        {
          id: 'i-missing',
          kind: 'update',
          personId: 'not-exist',
          personName: '已删除的人',
          after: { name: '已删除的人' },
        },
      ],
      ['att1'],
    );

    const res = applyDraft(data, draft, ['i-update', 'i-create', 'i-missing'], '2026-02-02T00:00:00.000Z');
    expect(res.applied).toBe(2);
    // 不修改入参
    expect(data.people).toHaveLength(1);
    expect(data.projects).toHaveLength(1);

    const next = res.data;
    expect(next.updatedAt).toBe('2026-02-02T00:00:00.000Z');

    const createdProject = next.projects.find((p) => p.name === '新项目')!;
    expect(createdProject).toBeTruthy();
    expect(createdProject.status).toBe('active');
    expect(createdProject.memberIds).toHaveLength(2);

    const zhang = next.people.find((p) => p.id === 'p1')!;
    expect(zhang.name).toBe('张三');
    expect(zhang.department).toBe('产品');
    expect(zhang.phone).toBe('139');
    expect(zhang.email).toBeUndefined();
    expect(zhang.role).toBe('Lead');
    expect(zhang.skills).toEqual(['Node.js', 'React']);
    expect(zhang.status).toBe('leave');
    expect(zhang.custom).toEqual({ f1: 'P7' });
    expect(zhang.attachmentIds).toEqual(['att1']);
    expect(zhang.updatedAt).toBe('2026-02-02T00:00:00.000Z');
    expect(zhang.projectRoles).toEqual([
      { projectId: 'prj1', role: '架构师' },
      { projectId: createdProject.id },
    ]);

    const li = next.people.find((p) => p.name === '李四')!;
    expect(li.id.startsWith('per_')).toBe(true);
    expect(li.email).toBe('li@example.com');
    expect(li.skills).toEqual(['Go']);
    expect(li.status).toBe('active');
    expect(li.attachmentIds).toEqual(['att1']);
    expect(li.createdAt).toBe('2026-02-02T00:00:00.000Z');
    expect(li.projectRoles).toEqual([
      { projectId: createdProject.id, role: '负责人' },
      { projectId: 'prj1' },
    ]);

    const prj1 = next.projects.find((p) => p.id === 'prj1')!;
    expect(prj1.memberIds).toEqual(['p1', li.id]);
    expect(createdProject.memberIds).toEqual(['p1', li.id]);
  });

  it('待建项目名称与现有项目同名时复用现有项目', () => {
    const data = fixture();
    const draft = draftWith(
      [
        {
          id: 'i1',
          kind: 'create',
          personName: '新人',
          after: {
            name: '新人',
            skills: [],
            status: 'active',
            projectRoles: [{ projectId: `${PENDING_PROJECT_PREFIX}官网改版` }],
          },
        },
      ],
      [],
    );
    const res = applyDraft(data, draft, ['i1'], NOW);
    expect(res.applied).toBe(1);
    expect(res.data.projects).toHaveLength(1);
    const created = res.data.people.find((p) => p.name === '新人')!;
    expect(created.projectRoles).toEqual([{ projectId: 'prj1' }]);
    expect(res.data.projects[0].memberIds).toEqual([created.id]);
  });

  it('选中条目全部无法应用时 applied 为 0', () => {
    const data = fixture();
    const draft = draftWith([
      { id: 'i1', kind: 'update', personId: 'missing', personName: 'X', after: { name: 'X' } },
    ]);
    const res = applyDraft(data, draft, ['i1'], NOW);
    expect(res.applied).toBe(0);
    expect(res.data.people).toHaveLength(1);
  });
});

describe('diffPersonInputs', () => {
  it('列出标量字段、技能、状态、项目（含待建项目与角色）、备注与自定义字段差异', () => {
    const data = fixture();
    const before: PersonInput = {
      name: '张三',
      phone: '138',
      email: 'z@example.com',
      department: '研发',
      title: '工程师',
      role: '开发',
      skills: ['Node.js'],
      status: 'active',
      projectRoles: [{ projectId: 'prj1', role: '后端' }],
      notes: '旧备注',
      custom: { f1: 'P6', f3: ['AWS'] },
    };
    const after: PersonInput = {
      name: '张三',
      phone: '139',
      email: 'z2@example.com',
      department: '产品',
      title: '负责人',
      role: 'PM',
      skills: ['Node.js', 'React'],
      status: 'inactive',
      projectRoles: [
        { projectId: 'prj1', role: '架构师' },
        { projectId: `${PENDING_PROJECT_PREFIX}新项目`, role: '负责人' },
      ],
      notes: '新备注',
      custom: { f1: 'P7', f2: 90, f3: ['AWS', 'CKA'] },
    };
    const diffs = diffPersonInputs(before, after, data);
    const byLabel = Object.fromEntries(diffs.map((d) => [d.label, d]));
    expect(byLabel['电话']).toMatchObject({ field: 'phone', from: '138', to: '139' });
    expect(byLabel['邮箱'].to).toBe('z2@example.com');
    expect(byLabel['部门']).toMatchObject({ from: '研发', to: '产品' });
    expect(byLabel['岗位']).toMatchObject({ from: '工程师', to: '负责人' });
    expect(byLabel['角色']).toMatchObject({ from: '开发', to: 'PM' });
    expect(byLabel['技能标签']).toMatchObject({ field: 'skills', from: 'Node.js', to: 'Node.js、React' });
    expect(byLabel['任职状态']).toMatchObject({ field: 'status', from: '在职', to: '离职' });
    expect(byLabel['所属项目']).toMatchObject({
      field: 'projectRoles',
      from: '官网改版（后端）',
      to: '官网改版（架构师）、新项目（负责人）',
    });
    expect(byLabel['备注']).toMatchObject({ from: '旧备注', to: '新备注' });
    expect(byLabel['自定义字段 · 职级']).toMatchObject({ field: 'custom.f1', from: 'P6', to: 'P7' });
    expect(byLabel['自定义字段 · 技能评分']).toMatchObject({ field: 'custom.f2', from: '', to: '90' });
    expect(byLabel['自定义字段 · 证书']).toMatchObject({ field: 'custom.f3', from: 'AWS', to: 'AWS、CKA' });
    expect(byLabel['姓名']).toBeUndefined();
  });

  it('新增条目（无 before）只列出有值的字段，未知项目回退显示 id', () => {
    const data = fixture();
    const diffs = diffPersonInputs(
      undefined,
      {
        name: '新人',
        skills: [],
        status: 'active',
        projectRoles: [{ projectId: 'unknown_prj' }],
        notes: '',
      },
      data,
    );
    const labels = diffs.map((d) => d.label);
    expect(labels).toEqual(['姓名', '任职状态', '所属项目']);
    expect(diffs.find((d) => d.label === '所属项目')?.to).toBe('unknown_prj');
  });

  it('无差异时返回空数组', () => {
    const data = fixture();
    const input: PersonInput = { name: '张三', skills: ['A'], status: 'active', projectRoles: [], custom: {} };
    expect(diffPersonInputs(input, { ...input, skills: ['A'] }, data)).toEqual([]);
  });
});

describe('diffAppData', () => {
  it('比较两份数据的人员、项目与附件差异', () => {
    const local = makeData({
      people: [
        makePerson({ id: 'p1', name: '张三', department: '研发' }),
        makePerson({ id: 'p2', name: '李四' }),
      ],
      projects: [makeProject({ id: 'j1', name: '项目一' }), makeProject({ id: 'j2', name: '项目二' })],
      attachments: [
        { id: 'a1', name: '本地.pdf', mime: '', size: 1, uploadedAt: NOW, parsed: false },
        { id: 'a2', name: '共有.pdf', mime: '', size: 1, uploadedAt: NOW, parsed: false },
      ],
    });
    const remote = makeData({
      people: [
        makePerson({ id: 'p1', name: '张三', department: '产品' }),
        makePerson({ id: 'p3', name: '王五' }),
      ],
      projects: [makeProject({ id: 'j2', name: '项目二' }), makeProject({ id: 'j3', name: '项目三', description: '新' })],
      attachments: [
        { id: 'a2', name: '共有.pdf', mime: '', size: 1, uploadedAt: NOW, parsed: false },
        { id: 'a3', name: '远端.pdf', mime: '', size: 1, uploadedAt: NOW, parsed: false },
      ],
    });
    expect(diffAppData(local, remote)).toEqual({
      peopleAdded: ['王五'],
      peopleRemoved: ['李四'],
      peopleChanged: ['张三'],
      projectsAdded: ['项目三'],
      projectsRemoved: ['项目一'],
      projectsChanged: [],
      attachmentsAdded: ['远端.pdf'],
      attachmentsRemoved: ['本地.pdf'],
    });
    expect(diffAppData(remote, local).peopleAdded).toEqual(['李四']);
  });
});