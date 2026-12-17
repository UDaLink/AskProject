import type { AIClient, AIMessage } from './client';
import { AIError } from './client';
import { contentToText } from './agent';
import { cleanSkills } from '../drafts';
import type { CustomFieldDef, ExtractionPerson, ExtractionResult } from '../types';

export interface ExtractionContext {
  customFields: CustomFieldDef[];
  existingPeople: Array<{ id: string; name: string }>;
  fileName?: string;
}

export function buildExtractionSystemPrompt(ctx: ExtractionContext): string {
  const existing = ctx.existingPeople.length
    ? ctx.existingPeople.slice(0, 300).map((p) => `${p.id}｜${p.name}`).join('\n')
    : '（暂无）';
  const fields = ctx.customFields.length
    ? ctx.customFields.map((f) => `- ${f.label}（${f.type}${f.options.length ? `，可选值：${f.options.join('、')}` : ''}）`).join('\n')
    : '（暂无）';
  return [
    '你是「问项 AskProject」的资料整理助手，负责从用户上传的资料中抽取人员信息，并整理为结构化录入草稿。',
    '只输出一个 JSON 对象，不要输出任何解释文字。JSON 结构如下：',
    '{',
    '  "summary": "一句话概括本次识别结果",',
    '  "people": [',
    '    {',
    '      "action": "create 或 update",',
    '      "id": "若匹配到已有人员，填其 id，否则省略",',
    '      "name": "姓名",',
    '      "phone": "电话（可选）",',
    '      "email": "邮箱（可选）",',
    '      "department": "部门（可选）",',
    '      "title": "岗位（可选）",',
    '      "role": "角色（可选）",',
    '      "skills": ["技能标签"],',
    '      "status": "active | leave | inactive（可选，默认 active）",',
    '      "notes": "备注（可选）",',
    '      "custom": { "自定义字段名称": "值" },',
    '      "projects": [ { "name": "项目名称", "role": "项目角色（可选）" } ]',
    '    }',
    '  ]',
    '}',
    '规则：',
    '1. 只抽取资料中明确出现的信息，不要编造；资料中没有的字段直接省略。',
    '2. 资料中同一人的多处信息合并为一条记录。',
    '3. 若人员与下方「已有人员」是同一个人，action 填 "update" 并给出其 id；否则 action 填 "create"。',
    '4. skills 使用简短标签数组；status 按 在职=active、休假=leave、离职=inactive 映射。',
    '5. custom 中只填写下方列出的自定义字段名称。',
    '6. 如果资料里没有任何人员信息，返回 { "summary": "未识别到人员信息", "people": [] }。',
    '',
    '自定义字段定义：',
    fields,
    '',
    '已有人员（id｜姓名）：',
    existing,
  ].join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 把模型返回的文本解析为规范化的抽取结果；解析失败抛出 AIError。 */
export function parseExtraction(content: string): ExtractionResult {
  let text = content.trim();
  // 去掉 Markdown 代码块围栏
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(text.slice(start, end + 1));
      } catch {
        throw new AIError('AI 返回的内容不是有效的 JSON，无法生成录入草稿');
      }
    } else {
      throw new AIError('AI 返回的内容不是有效的 JSON，无法生成录入草稿');
    }
  }
  return sanitizeExtraction(parsed);
}

function str(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

export function sanitizeExtraction(raw: unknown): ExtractionResult {
  if (!isRecord(raw)) throw new AIError('AI 返回的结果结构无效');
  const list = Array.isArray(raw.people) ? raw.people : [];
  const people: ExtractionPerson[] = [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const name = str(item.name);
    if (!name) continue;
    const ep: ExtractionPerson = { name };
    if (item.action === 'update' || item.action === 'create') ep.action = item.action;
    const id = str(item.id);
    if (id) ep.id = id;
    for (const key of ['phone', 'email', 'department', 'title', 'role', 'notes'] as const) {
      const v = str(item[key]);
      if (v) ep[key] = v;
    }
    if (item.skills !== undefined) {
      const skills = cleanSkills(item.skills);
      if (skills.length) ep.skills = skills;
    }
    const status = str(item.status);
    if (status) ep.status = status;
    if (isRecord(item.custom)) ep.custom = item.custom;
    if (Array.isArray(item.projects)) {
      const projects: Array<{ name: string; role?: string }> = [];
      for (const p of item.projects) {
        if (typeof p === 'string' && p.trim()) projects.push({ name: p.trim() });
        else if (isRecord(p)) {
          const pname = str(p.name);
          if (pname) {
            const role = str(p.role);
            projects.push(role ? { name: pname, role } : { name: pname });
          }
        }
      }
      if (projects.length) ep.projects = projects;
    }
    people.push(ep);
  }
  const summary = str(raw.summary);
  return summary ? { summary, people } : { people };
}

export async function extractFromText(
  client: AIClient,
  ctx: ExtractionContext,
  text: string,
): Promise<ExtractionResult> {
  const truncated = text.length > 60_000 ? `${text.slice(0, 60_000)}\n\n（内容过长已截断）` : text;
  const messages: AIMessage[] = [
    { role: 'system', content: buildExtractionSystemPrompt(ctx) },
    { role: 'user', content: `文件名：${ctx.fileName ?? '未命名资料'}\n\n资料正文：\n${truncated}` },
  ];
  const res = await client.chat(messages);
  return parseExtraction(contentToText(res.content));
}

export async function extractFromImage(
  client: AIClient,
  ctx: ExtractionContext,
  dataUrl: string,
): Promise<ExtractionResult> {
  const messages: AIMessage[] = [
    { role: 'system', content: buildExtractionSystemPrompt(ctx) },
    {
      role: 'user',
      content: [
        { type: 'text', text: `文件名：${ctx.fileName ?? '图片资料'}\n请从这张资料图片中抽取人员信息并输出 JSON。` },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    },
  ];
  const res = await client.chat(messages);
  return parseExtraction(contentToText(res.content));
}