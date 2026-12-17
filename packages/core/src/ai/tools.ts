import { filterPeople, findPerson, getProjectName, summarizeData } from '../query';
import type { AppData, Person } from '../types';
import type { AgentTool } from './agent';
import type { AIToolDef } from './client';

const STATUS_ALIASES: Record<string, string> = {
  在职: 'active',
  active: 'active',
  休假: 'leave',
  leave: 'leave',
  离职: 'inactive',
  inactive: 'inactive',
};

function compactPerson(data: AppData, p: Person) {
  return {
    id: p.id,
    name: p.name,
    department: p.department ?? null,
    title: p.title ?? null,
    role: p.role ?? null,
    status: p.status,
    skills: p.skills,
    projects: p.projectRoles.map((r) => ({
      name: getProjectName(data, r.projectId),
      role: r.role ?? null,
    })),
  };
}

function toolDef(name: string, description: string, parameters: Record<string, unknown>): AIToolDef {
  return { type: 'function', function: { name, description, parameters } };
}

/** 供 AI 对话调用的只读查询工具（基于当前本地数据执行）。 */
export function buildDataTools(getData: () => AppData): AgentTool[] {
  return [
    {
      definition: toolDef(
        'overview_stats',
        '获取系统概览统计：人员总数、任职状态分布、部门分布、项目数、资料数、自定义字段数',
        { type: 'object', properties: {}, additionalProperties: false },
      ),
      execute: () => summarizeData(getData()),
    },
    {
      definition: toolDef(
        'list_people',
        '按条件查询人员列表（返回 id、姓名、部门、岗位、角色、状态、技能、所属项目）。不传条件则返回前若干人；总数与返回条数分别给出。',
        {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '关键词，匹配姓名、电话、邮箱、部门、岗位、角色、技能、备注' },
            department: { type: 'string', description: '部门（精确匹配）' },
            status: { type: 'string', description: '任职状态：active(在职) / leave(休假) / inactive(离职)' },
            projectName: { type: 'string', description: '项目名称（精确匹配）' },
            skill: { type: 'string', description: '技能标签（精确匹配）' },
            limit: { type: 'number', description: '返回条数上限，默认 20，最大 50' },
          },
          additionalProperties: false,
        },
      ),
      execute: (args) => {
        const data = getData();
        let projectId: string | undefined;
        if (typeof args.projectName === 'string' && args.projectName.trim()) {
          projectId = data.projects.find((p) => p.name === args.projectName?.toString().trim())?.id ?? '__not_found__';
        }
        const statusRaw = typeof args.status === 'string' ? args.status.trim() : '';
        const status = statusRaw ? STATUS_ALIASES[statusRaw] ?? statusRaw : undefined;
        const filtered = filterPeople(data.people, {
          keyword: typeof args.keyword === 'string' ? args.keyword : undefined,
          department: typeof args.department === 'string' ? args.department : undefined,
          status,
          projectId,
          skill: typeof args.skill === 'string' ? args.skill : undefined,
        });
        const limit = Math.min(50, Math.max(1, typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.floor(args.limit) : 20));
        return {
          total: filtered.length,
          returned: Math.min(filtered.length, limit),
          people: filtered.slice(0, limit).map((p) => compactPerson(data, p)),
        };
      },
    },
    {
      definition: toolDef(
        'get_person',
        '获取单个人员的完整档案：基本信息、技能、状态、所属项目及角色、备注、自定义字段、关联资料 id',
        {
          type: 'object',
          properties: {
            id: { type: 'string', description: '人员 id（优先）' },
            name: { type: 'string', description: '姓名（可按姓名查找）' },
          },
          additionalProperties: false,
        },
      ),
      execute: (args) => {
        const data = getData();
        const person = findPerson(data, typeof args.id === 'string' ? args.id : typeof args.name === 'string' ? args.name : '');
        if (!person) return { error: '未找到匹配的人员' };
        return {
          ...compactPerson(data, person),
          phone: person.phone ?? null,
          email: person.email ?? null,
          notes: person.notes ?? null,
          custom: Object.fromEntries(
            data.customFields.map((def) => [def.label, person.custom[def.id] ?? null]),
          ),
          attachmentIds: person.attachmentIds,
          createdAt: person.createdAt,
          updatedAt: person.updatedAt,
        };
      },
    },
    {
      definition: toolDef('list_projects', '列出所有项目：名称、状态、描述、成员数量与成员姓名', {
        type: 'object',
        properties: {},
        additionalProperties: false,
      }),
      execute: () => {
        const data = getData();
        return {
          total: data.projects.length,
          projects: data.projects.map((p) => ({
            id: p.id,
            name: p.name,
            status: p.status,
            description: p.description,
            memberCount: p.memberIds.length,
            members: p.memberIds
              .map((id) => data.people.find((x) => x.id === id)?.name)
              .filter((n): n is string => Boolean(n)),
          })),
        };
      },
    },
    {
      definition: toolDef('list_custom_fields', '列出系统当前的自定义字段定义（名称、类型、可选项）', {
        type: 'object',
        properties: {},
        additionalProperties: false,
      }),
      execute: () => {
        const data = getData();
        return {
          fields: data.customFields.map((f) => ({ id: f.id, label: f.label, type: f.type, options: f.options })),
        };
      },
    },
  ];
}

/** 构建对话的系统提示词，告知模型当前系统概况与字段定义。 */
export function buildSystemPrompt(data: AppData, now: Date = new Date()): string {
  const stats = summarizeData(data);
  const statusCounts = Object.entries(stats.byStatus)
    .map(([k, v]) => `${k}:${v}`)
    .join('，') || '无';
  const customFields = data.customFields.length
    ? data.customFields.map((f) => `${f.label}（${f.type}${f.options.length ? `：${f.options.join('/')}` : ''}）`).join('；')
    : '无';
  return [
    '你是「问项 AskProject」内置的 AI 助手，帮助用户查询、统计和汇总项目与人员信息。',
    `今天是 ${now.toISOString().slice(0, 10)}。`,
    '规则：',
    '1. 涉及系统内人员、项目、统计的问题，必须先调用提供的只读工具获取真实数据，不要凭空编造。',
    '2. 人员 id 属于内部标识，回答中可省略；用姓名、部门、岗位等可读信息作答。',
    '3. 回答使用简体中文，简洁清晰；汇总类问题优先用短列表或小表格。',
    '4. 你只能查询数据，不能直接修改数据；如需录入新资料，请提示用户在 AI 助手中上传资料生成录入草稿。',
    `当前系统概况：人员 ${stats.totalPeople} 人（${statusCounts}），项目 ${stats.totalProjects} 个，资料 ${stats.totalAttachments} 份。`,
    `自定义字段：${customFields}。`,
    '任职状态取值：active = 在职，leave = 休假，inactive = 离职。',
  ].join('\n');
}