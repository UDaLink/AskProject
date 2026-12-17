import { describe, expect, it, vi } from 'vitest';
import {
  AIClient,
  AIError,
  buildDataTools,
  buildExtractionSystemPrompt,
  buildSystemPrompt,
  contentToText,
  extractFromImage,
  extractFromText,
  parseExtraction,
  runAgent,
  sanitizeExtraction,
} from '../src';
import type { AIMessage, AIToolDef, ExtractionContext } from '../src';
import { makeData, makeField, makePerson, makeProject, NOW } from './helpers';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const sseLine = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;

describe('AIClient', () => {
  const baseConfig = { baseUrl: 'https://api.example.com/v1/', apiKey: 'sk-test', model: 'test-model' };

  it('endpoint 规范化：去末尾斜杠、避免重复拼接、缺省为 OpenAI', () => {
    expect(new AIClient(baseConfig).endpoint).toBe('https://api.example.com/v1/chat/completions');
    expect(new AIClient({ ...baseConfig, baseUrl: 'https://api.example.com/v1/chat/completions' }).endpoint).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(new AIClient({ ...baseConfig, baseUrl: '' }).endpoint).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('chat 解析响应并返回消息与工具调用，请求体包含模型、工具与温度', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'overview_stats', arguments: '{}' } }],
            },
          },
        ],
      });
    }) as typeof fetch;
    const client = new AIClient(baseConfig, impl);
    const tools: AIToolDef[] = [
      { type: 'function', function: { name: 'overview_stats', description: '统计', parameters: { type: 'object' } } },
    ];
    const res = await client.chat([{ role: 'user', content: '现在有多少人？' }], { tools, temperature: 0.2 });
    expect(res.role).toBe('assistant');
    expect(res.content).toBe('');
    expect(res.tool_calls).toHaveLength(1);
    expect(res.tool_calls![0].function.name).toBe('overview_stats');

    expect(calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect(calls[0].init?.method).toBe('POST');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test');
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.model).toBe('test-model');
    expect(body.stream).toBe(false);
    expect(body.temperature).toBe(0.2);
    expect(body.tool_choice).toBe('auto');
    expect(body.tools).toHaveLength(1);
    expect(body.messages).toEqual([{ role: 'user', content: '现在有多少人？' }]);
  });

  it('chat 无 API Key 时不发送 Authorization，无工具时不发送 tools', async () => {
    let captured: RequestInit | undefined;
    const impl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = init;
      return jsonResponse({ choices: [{ message: { content: '你好' } }] });
    }) as typeof fetch;
    const client = new AIClient({ ...baseConfig, apiKey: '' }, impl);
    const res = await client.chat([{ role: 'user', content: 'hi' }]);
    expect(res.content).toBe('你好');
    expect(res.tool_calls).toBeUndefined();
    expect((captured?.headers as Record<string, string>).Authorization).toBeUndefined();
    const body = JSON.parse(String(captured?.body));
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    expect(body.temperature).toBeUndefined();
  });

  it('chat 错误处理：JSON 错误信息、纯文本错误、空响应体、网络异常、终止异常', async () => {
    const errJson = new AIClient(baseConfig, (async () =>
      jsonResponse({ error: { message: '余额不足' } }, 402)) as typeof fetch);
    await expect(errJson.chat([])).rejects.toMatchObject({ name: 'AIError', message: '余额不足', status: 402 });

    const errMessage = new AIClient(baseConfig, (async () =>
      jsonResponse({ message: '限流' }, 429)) as typeof fetch);
    await expect(errMessage.chat([])).rejects.toMatchObject({ message: '限流', status: 429 });

    const errText = new AIClient(baseConfig, (async () =>
      new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' })) as typeof fetch);
    await expect(errText.chat([])).rejects.toMatchObject({ message: 'Bad Gateway', status: 502 });

    const errEmpty = new AIClient(baseConfig, (async () =>
      new Response(null, { status: 500, statusText: 'Server Error' })) as typeof fetch);
    await expect(errEmpty.chat([])).rejects.toMatchObject({ message: 'Server Error', status: 500 });

    const network = new AIClient(baseConfig, (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch);
    await expect(network.chat([])).rejects.toMatchObject({ name: 'AIError', message: expect.stringContaining('无法连接') });

    const networkStr = new AIClient(baseConfig, (async () => {
      throw 'offline';
    }) as unknown as typeof fetch);
    await expect(networkStr.chat([])).rejects.toMatchObject({ name: 'AIError' });

    const aborted = new AIClient(baseConfig, (async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as typeof fetch);
    await expect(aborted.chat([])).rejects.toMatchObject({ name: 'AbortError' });

    const badJson = new AIClient(baseConfig, (async () => new Response('not json', { status: 200 })) as typeof fetch);
    await expect(badJson.chat([])).rejects.toMatchObject({ name: 'AIError', message: 'AI 服务返回了无法解析的响应' });

    const noMessage = new AIClient(baseConfig, (async () => jsonResponse({ choices: [] })) as typeof fetch);
    await expect(noMessage.chat([])).rejects.toMatchObject({ name: 'AIError', message: 'AI 服务响应中没有消息内容' });
  });

  it('chatStream 解析跨分片的 SSE：文本增量与工具调用累积', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":"共有"}}]}\n',
      '\ndata: {"choices":[{"delta":{"content":" 3 人"}}]}\n\n',
      'data: not-json\n\n',
      ': keep-alive\n\n',
      sseLine({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_a', function: { name: 'list_', arguments: '{"dep' } }] } }] }),
      sseLine({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'people', arguments: 'artment":"研发"}' } }] } }] }),
      sseLine({ choices: [{ delta: { tool_calls: [{ index: 1, id: 'call_b', function: { name: 'overview_stats', arguments: '' } }] } }] }),
      'data: {"choices":[{"delta":{}}]}\n\n',
      'data: [DONE]\n\n',
    ];
    let capturedInit: RequestInit | undefined;
    const impl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedInit = init;
      return sseResponse(chunks);
    }) as typeof fetch;
    const deltas: string[] = [];
    const client = new AIClient(baseConfig, impl);
    const res = await client.chatStream([{ role: 'user', content: '统计' }], {
      tools: [{ type: 'function', function: { name: 'list_people', description: '', parameters: {} } }],
      onDelta: (c) => deltas.push(c),
    });
    expect(deltas).toEqual(['共有', ' 3 人']);
    expect(res.content).toBe('共有 3 人');
    expect(res.tool_calls).toEqual([
      { id: 'call_a', type: 'function', function: { name: 'list_people', arguments: '{"department":"研发"}' } },
      { id: 'call_b', type: 'function', function: { name: 'overview_stats', arguments: '{}' } },
    ]);
    expect(JSON.parse(String(capturedInit?.body)).stream).toBe(true);
  });

  it('chatStream 仅工具调用时 content 为 null，并处理尾部落单行与缺省 id', async () => {
    const impl = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"overview_stats","arguments":""}}]}}]}'));
            controller.close();
          },
        }),
      )) as typeof fetch;
    const client = new AIClient(baseConfig, impl);
    const res = await client.chatStream([{ role: 'user', content: 'x' }]);
    expect(res.content).toBeNull();
    expect(res.tool_calls).toEqual([
      { id: 'call_0', type: 'function', function: { name: 'overview_stats', arguments: '{}' } },
    ]);
  });

  it('chatStream 无响应体时回退到 chat()；非 2xx 抛出 AIError', async () => {
    let n = 0;
    const impl = (async () => {
      n++;
      if (n === 1) return new Response(null, { status: 200 });
      return jsonResponse({ choices: [{ message: { content: '回退结果' } }] });
    }) as typeof fetch;
    const client = new AIClient(baseConfig, impl);
    const res = await client.chatStream([{ role: 'user', content: 'x' }]);
    expect(res.content).toBe('回退结果');
    expect(n).toBe(2);

    const failing = new AIClient(baseConfig, (async () => jsonResponse({ error: { message: '模型不存在' } }, 404)) as typeof fetch);
    await expect(failing.chatStream([])).rejects.toMatchObject({ name: 'AIError', status: 404, message: '模型不存在' });
  });

  it('chatStream 网络异常、读取异常与中止异常', async () => {
    const network = new AIClient(baseConfig, (async () => {
      throw new Error('dns');
    }) as typeof fetch);
    await expect(network.chatStream([])).rejects.toMatchObject({ name: 'AIError', message: expect.stringContaining('无法连接') });

    const aborted = new AIClient(baseConfig, (async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as typeof fetch);
    await expect(aborted.chatStream([])).rejects.toMatchObject({ name: 'AbortError' });

    // 流读取中途出错
    const brokenStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('stream broke'));
      },
    });
    const readerFail = new AIClient(baseConfig, (async () => new Response(brokenStream)) as typeof fetch);
    await expect(readerFail.chatStream([])).rejects.toMatchObject({
      name: 'AIError',
      message: expect.stringContaining('读取 AI 流式响应失败'),
    });

    // 流读取过程中被中止
    const abortStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new DOMException('aborted', 'AbortError'));
      },
    });
    const readerAbort = new AIClient(baseConfig, (async () => new Response(abortStream)) as typeof fetch);
    await expect(readerAbort.chatStream([])).rejects.toMatchObject({ name: 'AbortError' });

    const readerStr = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error('str-error');
      },
    });
    const readerFail2 = new AIClient(baseConfig, (async () => new Response(readerStr)) as typeof fetch);
    await expect(readerFail2.chatStream([])).rejects.toMatchObject({ name: 'AIError' });
  });
});

describe('runAgent 与 contentToText', () => {
  it('contentToText 处理字符串、多模态数组与空值', () => {
    expect(contentToText('abc')).toBe('abc');
    expect(
      contentToText([
        { type: 'text', text: 'hi ' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,xx' } },
        { type: 'text', text: 'there' },
      ]),
    ).toBe('hi there');
    expect(contentToText(null)).toBe('');
    expect(contentToText(undefined)).toBe('');
  });

  it('执行工具调用循环并返回最终回复、新消息与工具名', async () => {
    const chatStream = vi
      .fn()
      .mockResolvedValueOnce({
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_people', arguments: '{"department":"研发"}' } }],
      })
      .mockResolvedValueOnce({ role: 'assistant', content: '研发有 1 人' });
    const client = { chatStream } as unknown as AIClient;
    const execute = vi.fn((args: Record<string, unknown>) => ({ total: 1, args }));
    const tools = [
      {
        definition: {
          type: 'function' as const,
          function: { name: 'list_people', description: '查询人员', parameters: { type: 'object' } },
        },
        execute,
      },
    ];
    const onToolCall = vi.fn();
    const onDelta = vi.fn();
    const res = await runAgent({
      client,
      systemPrompt: '系统提示',
      history: [{ role: 'user', content: '研发有几个人？' }],
      tools,
      onToolCall,
      onDelta,
    });

    expect(res.reply).toBe('研发有 1 人');
    expect(res.toolNames).toEqual(['list_people']);
    expect(execute).toHaveBeenCalledWith({ department: '研发' });
    expect(onToolCall).toHaveBeenCalledWith({ name: 'list_people', args: { department: '研发' } });
    expect(chatStream).toHaveBeenCalledTimes(2);

    const firstMessages = chatStream.mock.calls[0][0] as AIMessage[];
    expect(firstMessages[0]).toEqual({ role: 'system', content: '系统提示' });
    expect(firstMessages[1]).toEqual({ role: 'user', content: '研发有几个人？' });
    expect(chatStream.mock.calls[0][1]).toMatchObject({ onDelta });
    expect((chatStream.mock.calls[0][1] as { tools: AIToolDef[] }).tools).toHaveLength(1);

    const secondMessages = chatStream.mock.calls[1][0] as AIMessage[];
    // 该数组在最终回复追加后长度为 5：system、user、assistant(tool_calls)、tool、assistant(reply)
    expect(secondMessages).toHaveLength(5);
    expect(secondMessages[2]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'c1' }] });
    expect(secondMessages[3]).toMatchObject({ role: 'tool', tool_call_id: 'c1', name: 'list_people' });
    expect(JSON.parse(String(secondMessages[3].content))).toEqual({ total: 1, args: { department: '研发' } });
    expect(secondMessages[1]).toEqual({ role: 'user', content: '研发有几个人？' });
    expect(chatStream.mock.calls[1][1]).toMatchObject({ onDelta });

    expect(res.newMessages).toHaveLength(3);
    expect(res.newMessages.map((m) => m.role)).toEqual(['assistant', 'tool', 'assistant']);
  });

  it('参数 JSON 无效时传空对象；未知工具与工具异常转为错误结果', async () => {
    const chatStream = vi
      .fn()
      .mockResolvedValueOnce({
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'c1', type: 'function', function: { name: 'bad_json', arguments: '{oops' } },
          { id: 'c2', type: 'function', function: { name: 'array_args', arguments: '[1,2]' } },
          { id: 'c3', type: 'function', function: { name: 'unknown_tool', arguments: '{}' } },
          { id: 'c4', type: 'function', function: { name: 'throws', arguments: '' } },
          { id: 'c5', type: 'function', function: { name: 'throws_str', arguments: '{}' } },
        ],
      })
      .mockResolvedValueOnce({ role: 'assistant', content: '完成' });
    const client = { chatStream } as unknown as AIClient;
    const received: Array<Record<string, unknown>> = [];
    const mk = (name: string, execute: (a: Record<string, unknown>) => unknown) => ({
      definition: { type: 'function' as const, function: { name, description: '', parameters: {} } },
      execute: (args: Record<string, unknown>) => {
        received.push(args);
        return execute(args);
      },
    });
    const tools = [
      mk('bad_json', () => 'ok'),
      mk('array_args', () => 'ok'),
      mk('throws', () => {
        throw new Error('tool failed');
      }),
      mk('throws_str', () => {
        throw 'string failure';
      }),
    ];
    const res = await runAgent({ client, systemPrompt: 's', history: [{ role: 'user', content: 'u' }], tools });
    expect(res.reply).toBe('完成');
    expect(res.toolNames).toEqual(['bad_json', 'array_args', 'unknown_tool', 'throws', 'throws_str']);
    expect(received[0]).toEqual({});
    expect(received[1]).toEqual({});

    const msgs = chatStream.mock.calls[1][0] as AIMessage[];
    const toolMsgs = msgs.filter((m) => m.role === 'tool');
    expect(toolMsgs).toHaveLength(5);
    expect(JSON.parse(String(toolMsgs[2].content))).toEqual({ error: '未知工具：unknown_tool' });
    expect(JSON.parse(String(toolMsgs[3].content))).toEqual({ error: 'tool failed' });
    expect(JSON.parse(String(toolMsgs[4].content))).toEqual({ error: 'string failure' });
  });

  it('超过最大步数后强制模型直接总结（不再提供工具）', async () => {
    const chatStream = vi.fn().mockResolvedValue({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c', type: 'function', function: { name: 't', arguments: '{}' } }],
    });
    chatStream.mockResolvedValueOnce({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c', type: 'function', function: { name: 't', arguments: '{}' } }],
    });
    chatStream.mockResolvedValueOnce({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c', type: 'function', function: { name: 't', arguments: '{}' } }],
    });
    // 前两次调用返回工具调用，第三次（最终总结）返回文本
    chatStream.mockReset();
    const toolReply = {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c', type: 'function', function: { name: 't', arguments: '{}' } }],
    };
    chatStream.mockResolvedValueOnce(toolReply).mockResolvedValueOnce(toolReply).mockResolvedValueOnce({
      role: 'assistant',
      content: '最终总结',
    });
    const client = { chatStream } as unknown as AIClient;
    const res = await runAgent({
      client,
      systemPrompt: 's',
      history: [],
      tools: [{ definition: { type: 'function', function: { name: 't', description: '', parameters: {} } }, execute: () => 'r' }],
      maxSteps: 2,
    });
    expect(res.reply).toBe('最终总结');
    expect(res.toolNames).toEqual(['t', 't']);
    expect(chatStream).toHaveBeenCalledTimes(3);
    const finalOpts = chatStream.mock.calls[2][1] as { tools?: unknown };
    expect(finalOpts.tools).toBeUndefined();
    expect(res.newMessages).toHaveLength(5);
  });

  it('未提供工具时不发送 tools', async () => {
    const chatStream = vi.fn().mockResolvedValue({ role: 'assistant', content: '直接回答' });
    const client = { chatStream } as unknown as AIClient;
    const res = await runAgent({ client, systemPrompt: 's', history: [{ role: 'user', content: 'q' }] });
    expect(res.reply).toBe('直接回答');
    expect(res.toolNames).toEqual([]);
    expect((chatStream.mock.calls[0][1] as { tools?: unknown }).tools).toBeUndefined();
  });
});

describe('数据查询工具与系统提示词', () => {
  const data = makeData({
    people: [
      makePerson({
        id: 'p1',
        name: '张三',
        phone: '138',
        email: 'z@example.com',
        department: '研发',
        title: '后端',
        role: 'TL',
        status: 'active',
        skills: ['Node.js'],
        notes: '核心',
        projectRoles: [{ projectId: 'j1', role: '后端负责人' }],
        custom: { f1: 'P6' },
        attachmentIds: ['att1'],
      }),
      makePerson({ id: 'p2', name: '李四', department: '设计', status: 'leave', skills: ['Figma'] }),
      makePerson({ id: 'p3', name: '王五', department: '研发', status: 'inactive', skills: ['React'] }),
    ],
    projects: [makeProject({ id: 'j1', name: '官网改版', description: '改版', memberIds: ['p1', 'missing'] })],
    customFields: [makeField({ id: 'f1', label: '职级', type: 'text', options: ['P5', 'P6'] })],
  });

  function getTool(name: string) {
    const tool = buildDataTools(() => data).find((t) => t.definition.function.name === name);
    if (!tool) throw new Error(`missing tool ${name}`);
    return tool;
  }

  it('提供五个只读工具', () => {
    const names = buildDataTools(() => data).map((t) => t.definition.function.name);
    expect(names).toEqual(['overview_stats', 'list_people', 'get_person', 'list_projects', 'list_custom_fields']);
    for (const t of buildDataTools(() => data)) {
      expect(t.definition.type).toBe('function');
      expect(t.definition.function.description).toBeTruthy();
    }
  });

  it('overview_stats 返回统计概览', async () => {
    const result = (await getTool('overview_stats').execute({})) as Record<string, unknown>;
    expect(result).toMatchObject({
      totalPeople: 3,
      byStatus: { active: 1, leave: 1, inactive: 1 },
      byDepartment: { 研发: 2, 设计: 1 },
      totalProjects: 1,
      totalAttachments: 0,
      totalCustomFields: 1,
    });
  });

  it('list_people 支持关键词、部门、状态别名、项目名、技能与条数限制', async () => {
    const tool = getTool('list_people');
    const all = (await tool.execute({})) as any;
    expect(all.total).toBe(3);
    expect(all.returned).toBe(3);
    expect(all.people[0]).toEqual({
      id: 'p1',
      name: '张三',
      department: '研发',
      title: '后端',
      role: 'TL',
      status: 'active',
      skills: ['Node.js'],
      projects: [{ name: '官网改版', role: '后端负责人' }],
    });

    expect(((await tool.execute({ department: '研发' })) as any).people.map((p: any) => p.id)).toEqual(['p1', 'p3']);
    expect(((await tool.execute({ status: '在职' })) as any).people.map((p: any) => p.id)).toEqual(['p1']);
    expect(((await tool.execute({ status: 'leave' })) as any).total).toBe(1);
    expect(((await tool.execute({ status: 'custom_status' })) as any).total).toBe(0);
    expect(((await tool.execute({ projectName: '官网改版' })) as any).people.map((p: any) => p.id)).toEqual(['p1']);
    expect(((await tool.execute({ projectName: '不存在的项目' })) as any).total).toBe(0);
    expect(((await tool.execute({ skill: 'figma' })) as any).people.map((p: any) => p.id)).toEqual(['p2']);
    expect(((await tool.execute({ keyword: '核心' })) as any).people.map((p: any) => p.id)).toEqual(['p1']);

    const limited = (await tool.execute({ limit: 1 })) as any;
    expect(limited.total).toBe(3);
    expect(limited.returned).toBe(1);
    expect(limited.people).toHaveLength(1);
    expect(((await tool.execute({ limit: 0 })) as any).returned).toBe(1);
    expect(((await tool.execute({ limit: 999 })) as any).returned).toBe(3);
    expect(((await tool.execute({ limit: 1.9 })) as any).returned).toBe(1);
    expect(((await tool.execute({ limit: Number.NaN })) as any).returned).toBe(3);
    expect(((await tool.execute({ limit: '2' })) as any).returned).toBe(3);
  });

  it('list_people 在大数据量下受上限 50 限制', async () => {
    const big = makeData({ people: Array.from({ length: 80 }, (_, i) => makePerson({ id: `p${i}`, name: `人${i}` })) });
    const tool = buildDataTools(() => big).find((t) => t.definition.function.name === 'list_people')!;
    const res = (await tool.execute({ limit: 100 })) as any;
    expect(res.total).toBe(80);
    expect(res.returned).toBe(50);
    expect(res.people).toHaveLength(50);
  });

  it('get_person 按 id 或姓名查找并返回完整档案', async () => {
    const tool = getTool('get_person');
    const byId = (await tool.execute({ id: 'p1' })) as any;
    expect(byId).toMatchObject({
      id: 'p1',
      phone: '138',
      email: 'z@example.com',
      notes: '核心',
      custom: { 职级: 'P6' },
      attachmentIds: ['att1'],
      createdAt: NOW,
      updatedAt: NOW,
    });
    const byName = (await tool.execute({ name: '李四' })) as any;
    expect(byName).toMatchObject({ id: 'p2', phone: null, email: null, notes: null, custom: { 职级: null } });
    expect(await tool.execute({ name: '不存在' })).toEqual({ error: '未找到匹配的人员' });
    expect(await tool.execute({})).toEqual({ error: '未找到匹配的人员' });
    // id 不是字符串时回退到 name
    expect(((await tool.execute({ id: 123, name: '王五' })) as any).id).toBe('p3');
  });

  it('list_projects 与 list_custom_fields 返回概要', async () => {
    const projects = (await getTool('list_projects').execute({})) as any;
    expect(projects.total).toBe(1);
    expect(projects.projects[0]).toEqual({
      id: 'j1',
      name: '官网改版',
      status: 'active',
      description: '改版',
      memberCount: 2,
      members: ['张三'],
    });
    const fields = (await getTool('list_custom_fields').execute({})) as any;
    expect(fields.fields).toEqual([{ id: 'f1', label: '职级', type: 'text', options: ['P5', 'P6'] }]);
  });

  it('buildSystemPrompt 包含日期、统计概况与自定义字段定义', () => {
    const prompt = buildSystemPrompt(data, new Date('2026-12-17T00:00:00.000Z'));
    expect(prompt).toContain('今天是 2026-12-17');
    expect(prompt).toContain('人员 3 人（active:1，leave:1，inactive:1）');
    expect(prompt).toContain('项目 1 个，资料 0 份');
    expect(prompt).toContain('职级（text：P5/P6）');
    expect(prompt).toContain('active = 在职');

    const emptyPrompt = buildSystemPrompt(makeData(), new Date('2026-01-01T00:00:00.000Z'));
    expect(emptyPrompt).toContain('人员 0 人（无）');
    expect(emptyPrompt).toContain('自定义字段：无。');
  });
});

describe('资料抽取', () => {
  const ctx: ExtractionContext = {
    customFields: [makeField({ id: 'f1', label: '职级', type: 'text', options: ['P5', 'P6'] }), makeField({ id: 'f2', label: '证书', type: 'multiselect' })],
    existingPeople: [{ id: 'p1', name: '张三' }],
    fileName: '简历.pdf',
  };

  it('buildExtractionSystemPrompt 包含自定义字段与已有人员，空上下文显示暂无', () => {
    const prompt = buildExtractionSystemPrompt(ctx);
    expect(prompt).toContain('- 职级（text，可选值：P5、P6）');
    expect(prompt).toContain('- 证书（multiselect）');
    expect(prompt).toContain('p1｜张三');

    const empty = buildExtractionSystemPrompt({ customFields: [], existingPeople: [] });
    expect(empty).toContain('（暂无）');
  });

  it('parseExtraction 支持纯 JSON、Markdown 代码块与夹杂说明文字', () => {
    expect(parseExtraction('{"summary":"s","people":[{"name":"张三"}]}')).toEqual({
      summary: 's',
      people: [{ name: '张三' }],
    });
    expect(parseExtraction('```json\n{"people":[{"name":"李四"}]}\n```')).toEqual({ people: [{ name: '李四' }] });
    expect(parseExtraction('好的，结果如下：\n```\n{"people":[{"name":"王五"}]}\n```\n以上。')).toEqual({
      people: [{ name: '王五' }],
    });
    expect(parseExtraction('前缀 {"people":[]} 后缀')).toEqual({ people: [] });
    expect(() => parseExtraction('完全不是 JSON')).toThrowError(AIError);
    expect(() => parseExtraction('{坏掉的 json}')).toThrowError(AIError);
    expect(() => parseExtraction('[]')).toThrowError(AIError);
    expect(() => parseExtraction('"字符串"')).toThrowError(AIError);
  });

  it('sanitizeExtraction 清洗字段、技能、项目与非法条目', () => {
    const res = sanitizeExtraction({
      summary: ' 汇总 ',
      people: [
        'not-an-object',
        { name: '   ' },
        {
          action: 'update',
          id: 123,
          name: '张三',
          phone: 13800000000,
          email: ' z@example.com ',
          department: '研发',
          title: '工程师',
          role: 'TL',
          notes: '备注',
          skills: 'Go, Rust',
          status: '在职',
          custom: { 职级: 'P6' },
          projects: ['项目A', { name: '项目B', role: '负责人' }, { name: '项目C' }, { role: '无名称' }, { name: '   ' }, 42, null],
        },
        { name: '李四', action: 'delete', skills: ['', ' '], projects: [], custom: 'bad', status: '' },
        { name: 42 },
      ],
    });
    expect(res.summary).toBe('汇总');
    expect(res.people).toHaveLength(3);
    const first = res.people[0];
    expect(first).toEqual({
      name: '张三',
      action: 'update',
      id: '123',
      phone: '13800000000',
      email: 'z@example.com',
      department: '研发',
      title: '工程师',
      role: 'TL',
      notes: '备注',
      skills: ['Go', 'Rust'],
      status: '在职',
      custom: { 职级: 'P6' },
      projects: [{ name: '项目A' }, { name: '项目B', role: '负责人' }, { name: '项目C' }],
    });
    const second = res.people[1];
    expect(second).toEqual({ name: '李四' });
    expect(res.people[2]).toEqual({ name: '42' });
    expect(sanitizeExtraction({ people: 'not-array' })).toEqual({ people: [] });
    expect(() => sanitizeExtraction(null)).toThrowError(AIError);
  });

  it('extractFromText 发送文本并在过长时截断，解析返回结果', async () => {
    const chat = vi.fn().mockResolvedValue({
      role: 'assistant',
      content: '```json\n{"summary":"识别 1 人","people":[{"name":"张三"}]}\n```',
    });
    const client = { chat } as unknown as AIClient;
    const res = await extractFromText(client, ctx, '这是一份简历正文');
    expect(res).toEqual({ summary: '识别 1 人', people: [{ name: '张三' }] });
    const messages = chat.mock.calls[0][0] as AIMessage[];
    expect(messages[0].role).toBe('system');
    expect(String(messages[0].content)).toContain('p1｜张三');
    expect(messages[1].role).toBe('user');
    expect(String(messages[1].content)).toContain('文件名：简历.pdf');
    expect(String(messages[1].content)).toContain('这是一份简历正文');
    expect(chat.mock.calls[0][1]).toBeUndefined();

    const longText = '字'.repeat(70_000);
    await extractFromText(client, { ...ctx, fileName: undefined }, longText);
    const longUser = String((chat.mock.calls[1][0] as AIMessage[])[1].content);
    expect(longUser).toContain('文件名：未命名资料');
    expect(longUser).toContain('（内容过长已截断）');
    expect(longUser.length).toBeLessThan(60_500);
  });

  it('extractFromImage 以多模态消息发送图片 data URL', async () => {
    const chat = vi.fn().mockResolvedValue({ role: 'assistant', content: '{"people":[]}' });
    const client = { chat } as unknown as AIClient;
    const res = await extractFromImage(client, { customFields: [], existingPeople: [], fileName: '截图.png' }, 'data:image/png;base64,AAAA');
    expect(res).toEqual({ people: [] });
    const messages = chat.mock.calls[0][0] as AIMessage[];
    expect(messages[1].content).toEqual([
      { type: 'text', text: '文件名：截图.png\n请从这张资料图片中抽取人员信息并输出 JSON。' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);

    await extractFromImage(client, { customFields: [], existingPeople: [] }, 'data:image/jpeg;base64,BBBB');
    const defaultNameMsgs = chat.mock.calls[1][0] as AIMessage[];
    expect((defaultNameMsgs[1].content as Array<{ type: string; text?: string }>)[0].text).toContain('文件名：图片资料');
  });
});