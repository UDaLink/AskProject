import { describe, expect, it } from 'vitest';
import {
  applyPeopleImport,
  parseCsv,
  parsePeopleImportTable,
  peopleImportTemplate,
  serializePeopleCsv,
} from '../src';
import { makeData, makeField, makePerson, makeProject, NOW } from './helpers';

describe('CSV 解析与导出', () => {
  it('parseCsv 支持 BOM、引号、转义引号、逗号、换行与 CRLF', () => {
    const text = '\uFEFF姓名,备注\r\n张三,"你好, ""朋友"""\r\n李四,"第一行\n第二行"\r\n';
    const rows = parseCsv(text);
    expect(rows).toEqual([
      ['姓名', '备注'],
      ['张三', '你好, "朋友"'],
      ['李四', '第一行\n第二行'],
    ]);
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('a,b')).toEqual([['a', 'b']]);
    expect(parseCsv('a,')).toEqual([['a', '']]);
  });

  it('serializePeopleCsv 导出标准列、状态中文、项目角色与自定义字段，并可转义特殊字符', () => {
    const field = makeField({ id: 'cf1', label: '职级', type: 'text' });
    const multi = makeField({ id: 'cf2', label: '证书', type: 'multiselect', options: ['PMP', 'CPA'] });
    const data = makeData({
      customFields: [field, multi],
      projects: [makeProject({ id: 'p1', name: '官网改版' })],
      people: [
        makePerson({
          name: '张三',
          phone: '13800000000',
          email: 'a@example.com',
          department: '产品部',
          title: '产品经理',
          role: '负责人',
          skills: ['Axure', '数据分析'],
          status: 'leave',
          projectRoles: [{ projectId: 'p1', role: '产品' }],
          notes: '擅长 "沟通", 有经验',
          custom: { cf1: 'P7', cf2: ['PMP', 'CPA'] },
        }),
      ],
    });
    const csv = serializePeopleCsv(data);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('姓名,电话,邮箱,部门,岗位,角色,技能,任职状态,所属项目,备注,职级,证书');
    expect(lines[1]).toBe(
      '张三,13800000000,a@example.com,产品部,产品经理,负责人,"Axure, 数据分析",休假,官网改版:产品,"擅长 ""沟通"", 有经验",P7,"PMP, CPA"',
    );
    expect(peopleImportTemplate(data)).toBe(lines[0]);
  });

  it('serializePeopleCsv 对缺失项目与未填字段做降级处理', () => {
    const data = makeData({
      people: [
        makePerson({
          name: '李四',
          status: 'inactive',
          projectRoles: [{ projectId: 'missing' }, { projectId: 'missing', role: '开发' }],
        }),
      ],
    });
    const row = serializePeopleCsv(data).split('\r\n')[1];
    expect(row).toBe('李四,,,,,,,离职,missing; missing:开发,');
  });
});

describe('parsePeopleImportTable', () => {
  it('自动识别中英文表头与自定义字段，忽略未知列并记录行号', () => {
    const data = makeData({
      customFields: [makeField({ id: 'cf1', label: '职级', type: 'text' })],
      people: [makePerson({ id: 'per_exist', name: '王五' })],
    });
    const table = [
      ['name', 'Mobile', 'E-mail', '部门', 'Position', '技能', 'Status', 'Projects', '职级', '神秘列'],
      [' 张三 ', '138', 'z@e.com', '研发部', '前端', 'React、TS', '在职', '官网改版:前端; 新项目', 'P6', 'x'],
      ['王五', '', '', '', '', '', '', '', '', ''],
    ];
    const result = parsePeopleImportTable(table, data);
    expect(result.missingName).toBe(false);
    expect(result.unknownHeaders).toEqual(['神秘列']);
    expect(result.rows).toHaveLength(2);
    const first = result.rows[0];
    expect(first.rowNumber).toBe(2);
    expect(first.name).toBe('张三');
    expect(first.issues).toEqual([]);
    expect(first.input).toMatchObject({
      name: '张三',
      phone: '138',
      email: 'z@e.com',
      department: '研发部',
      title: '前端',
      skills: ['React', 'TS'],
      status: 'active',
      custom: { cf1: 'P6' },
    });
    expect(first.projects).toEqual([{ name: '官网改版', role: '前端' }, { name: '新项目' }]);
    expect(first.existingId).toBeUndefined();
    const second = result.rows[1];
    expect(second.existingId).toBe('per_exist');
    expect(second.rowNumber).toBe(3);
  });

  it('缺少姓名列或表格为空时返回 missingName', () => {
    const data = makeData();
    expect(parsePeopleImportTable([], data).missingName).toBe(true);
    expect(parsePeopleImportTable([['', ''], [' ', '']], data).missingName).toBe(true);
    const res = parsePeopleImportTable([['部门', '电话'], ['研发', '1']], data);
    expect(res.missingName).toBe(true);
    expect(res.rows).toEqual([]);
    expect(res.unknownHeaders).toEqual([]);
  });

  it('校验必填、状态、数字、选项、文件内重复与自定义字段类型', () => {
    const data = makeData({
      customFields: [
        makeField({ id: 'n', label: '工龄', type: 'number' }),
        makeField({ id: 's', label: '级别', type: 'select', options: ['P5', 'P6'] }),
        makeField({ id: 'm', label: '标签', type: 'multiselect', options: ['A', 'B'] }),
        makeField({ id: 'd', label: '入职日期', type: 'date' }),
      ],
    });
    const table = [
      ['姓名', '任职状态', '工龄', '级别', '标签', '入职日期', '电话'],
      ['', '在职', '', '', '', '', ''],
      ['甲', '未知', '1,200', 'p6', 'a，X', '2026-01-01', '1'],
      ['乙', '休假', 'abc', 'P9', '', '', '2'],
      ['甲', '', '', '', '', '', '3'],
      ['丙', '离职', '', '', '', '', ''],
      ['   ', '', '', '', '', '', ' '],
      ['丁', '', '0', '', '', '', ''],
    ];
    const res = parsePeopleImportTable(table, data);
    expect(res.missingName).toBe(false);
    expect(res.rows).toHaveLength(6);

    expect(res.rows[0].issues).toEqual([{ code: 'missing_name' }]);

    const jia = res.rows[1];
    expect(jia.input.status).toBeUndefined();
    expect(jia.input.custom).toEqual({ n: 1200, s: 'P6', d: '2026-01-01' });
    expect(jia.issues).toEqual([
      { code: 'invalid_status', field: '任职状态', value: '未知' },
      { code: 'invalid_option', field: '标签', value: 'X' },
    ]);

    const yi = res.rows[2];
    expect(yi.input.status).toBe('leave');
    expect(yi.issues).toEqual([
      { code: 'invalid_number', field: '工龄', value: 'abc' },
      { code: 'invalid_option', field: '级别', value: 'P9' },
    ]);

    const dup = res.rows[3];
    expect(dup.name).toBe('甲');
    expect(dup.issues).toEqual([{ code: 'duplicate_in_file', row: 3 }]);

    expect(res.rows[4].input.status).toBe('inactive');
    expect(res.rows[4].issues).toEqual([]);
    expect(res.rows[5].input.custom).toEqual({ n: 0 });
  });

  it('重复表头与空表头不会覆盖已识别列', () => {
    const data = makeData({
      customFields: [makeField({ id: 'cf1', label: '职级', type: 'text' })],
    });
    const table = [
      ['', '姓名', 'Name', '职级', '职级'],
      ['', '张三', '李四', 'P7', 'P8'],
    ];
    const res = parsePeopleImportTable(table, data);
    expect(res.rows[0].name).toBe('张三');
    expect(res.rows[0].input.custom).toEqual({ cf1: 'P7' });
    expect(res.unknownHeaders).toEqual(['Name', '职级']);
  });
});

describe('applyPeopleImport', () => {
  const makeTable = (data = makeData()) =>
    parsePeopleImportTable(
      [
        ['姓名', '电话', '部门', '技能', '所属项目', '备注'],
        ['张三', '138', '研发部', 'React,TS', '官网改版:前端; 新项目', '新成员'],
        ['李四', '139', '产品部', '', '官网改版', ''],
        ['坏数据', '000', '', '', '', ''],
      ],
      data,
    );

  it('只写入校验通过的行，自动创建不存在的项目并同步项目成员', () => {
    const data = makeData({ projects: [makeProject({ id: 'p1', name: '官网改版' })] });
    const parsed = makeTable(data);
    parsed.rows[2].issues.push({ code: 'invalid_status', field: '任职状态', value: '未知' });
    const result = applyPeopleImport(data, parsed.rows, 'skip', NOW);
    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.createdProjects).toEqual(['新项目']);
    expect(result.data.people.map((p) => p.name)).toEqual(['张三', '李四']);
    const zhang = result.data.people[0];
    const p1 = result.data.projects.find((p) => p.id === 'p1')!;
    const p2 = result.data.projects.find((p) => p.name === '新项目')!;
    expect(p1.memberIds).toEqual([zhang.id, result.data.people[1].id]);
    expect(p2.memberIds).toEqual([zhang.id]);
    expect(zhang.projectRoles).toEqual([
      { projectId: 'p1', role: '前端' },
      { projectId: p2.id },
    ]);
    expect(zhang.createdAt).toBe(NOW);
    expect(zhang.updatedAt).toBe(NOW);
    // 原数据不被修改
    expect(data.people).toEqual([]);
  });

  it('同名人员默认跳过，不新增也不修改已有数据', () => {
    const data = makeData({
      projects: [makeProject({ id: 'p1', name: '官网改版' })],
      people: [makePerson({ id: 'per1', name: '张三', phone: '旧电话', department: '旧部门', status: 'leave' })],
    });
    const parsed = makeTable(data);
    parsed.rows[2].issues.push({ code: 'missing_name' });
    const result = applyPeopleImport(data, parsed.rows, 'skip', NOW);
    expect(result.created).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.data.people).toHaveLength(2);
    const existing = result.data.people[0];
    expect(existing.phone).toBe('旧电话');
    expect(existing.department).toBe('旧部门');
    expect(existing.status).toBe('leave');
    expect(existing.updatedAt).toBe(NOW);
  });

  it('更新模式按非空字段覆盖同名人员，并替换项目关联、合并自定义字段', () => {
    const field = makeField({ id: 'cf1', label: '职级', type: 'text' });
    const data = makeData({
      customFields: [field],
      projects: [
        makeProject({ id: 'p1', name: '官网改版', memberIds: ['per1'] }),
        makeProject({ id: 'old', name: '旧项目', memberIds: ['per1'] }),
      ],
      people: [
        makePerson({
          id: 'per1',
          name: '张三',
          phone: '旧电话',
          email: 'keep@example.com',
          department: '旧部门',
          skills: ['旧技能'],
          status: 'leave',
          projectRoles: [{ projectId: 'old', role: '旧角色' }],
          notes: '旧备注',
          custom: { cf1: 'P5', keep: 'x' },
        }),
      ],
    });
    const parsed = parsePeopleImportTable(
      [
        ['姓名', '电话', '邮箱', '部门', '技能', '任职状态', '所属项目', '备注', '职级'],
        ['张三', '新电话', '', '新部门', 'Vue、Node', '在职', '官网改版:前端', '', 'P8'],
      ],
      data,
    );
    const result = applyPeopleImport(data, parsed.rows, 'update', NOW);
    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    const person = result.data.people[0];
    expect(person.phone).toBe('新电话');
    expect(person.email).toBe('keep@example.com');
    expect(person.department).toBe('新部门');
    expect(person.skills).toEqual(['Vue', 'Node']);
    expect(person.status).toBe('active');
    expect(person.notes).toBe('旧备注');
    expect(person.projectRoles).toEqual([{ projectId: 'p1', role: '前端' }]);
    expect(person.custom).toEqual({ cf1: 'P8', keep: 'x' });
    const p1 = result.data.projects.find((p) => p.id === 'p1')!;
    const old = result.data.projects.find((p) => p.id === 'old')!;
    expect(p1.memberIds).toEqual(['per1']);
    expect(old.memberIds).toEqual([]);
  });

  it('更新模式所属项目列为空时保留原项目关联；更新时匹配不到原人员则新增', () => {
    const data = makeData({
      projects: [makeProject({ id: 'p1', name: '官网改版', memberIds: ['per1'] })],
      people: [makePerson({ id: 'per1', name: '张三', projectRoles: [{ projectId: 'p1' }] })],
    });
    const parsed = parsePeopleImportTable(
      [
        ['姓名', '所属项目'],
        ['张三', ''],
      ],
      data,
    );
    // 模拟预览后原人员被删除：existingId 失效时应按新增处理
    parsed.rows[0].existingId = 'per_gone';
    const parsedExisting = parsePeopleImportTable(
      [
        ['姓名', '所属项目'],
        ['张三', ''],
      ],
      data,
    );
    const keep = applyPeopleImport(data, parsedExisting.rows, 'update', NOW);
    expect(keep.data.people[0].projectRoles).toEqual([{ projectId: 'p1' }]);
    expect(keep.data.projects[0].memberIds).toEqual(['per1']);

    const fallback = applyPeopleImport(data, parsed.rows, 'update', NOW);
    expect(fallback.created).toBe(1);
    expect(fallback.updated).toBe(0);
    expect(fallback.data.people).toHaveLength(2);
  });

  it('无有效行时返回原数据副本且不产生写入', () => {
    const data = makeData();
    const parsed = parsePeopleImportTable([['姓名', '状态'], ['', '未知']], data);
    expect(parsed.rows[0].issues.map((i) => i.code)).toEqual(['missing_name', 'invalid_status']);
    const result = applyPeopleImport(data, parsed.rows, 'skip', NOW);
    expect(result.created + result.updated + result.skipped).toBe(0);
    expect(result.data).toEqual(data);
    expect(result.data).not.toBe(data);
  });
});