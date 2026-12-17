export interface AIConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type AIContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface AIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | AIContentPart[] | null;
  tool_calls?: AIToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface AIToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatOptions {
  tools?: AIToolDef[];
  onDelta?: (chunk: string) => void;
  signal?: AbortSignal;
  temperature?: number;
}

export class AIError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AIError';
    this.status = status;
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const data = JSON.parse(text) as { error?: { message?: string }; message?: string };
      return data.error?.message || data.message || text || res.statusText;
    } catch {
      return text || res.statusText;
    }
  } catch {
    return res.statusText;
  }
}

interface StreamToolAccumulator {
  id: string;
  name: string;
  arguments: string;
}

/** OpenAI 兼容协议的对话客户端，支持工具调用与流式输出。 */
export class AIClient {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly config: AIConfig,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  get endpoint(): string {
    const base = (this.config.baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
    return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const key = this.config.apiKey?.trim();
    if (key) headers.Authorization = `Bearer ${key}`;
    return headers;
  }

  private body(messages: AIMessage[], opts: ChatOptions, stream: boolean): string {
    const payload: Record<string, unknown> = {
      model: this.config.model,
      messages,
      stream,
    };
    if (opts.tools && opts.tools.length > 0) {
      payload.tools = opts.tools;
      payload.tool_choice = 'auto';
    }
    if (typeof opts.temperature === 'number') payload.temperature = opts.temperature;
    return JSON.stringify(payload);
  }

  async chat(messages: AIMessage[], opts: ChatOptions = {}): Promise<AIMessage> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: this.headers(),
        body: this.body(messages, opts, false),
        signal: opts.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new AIError(`无法连接 AI 服务：${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) throw new AIError(await readError(res), res.status);
    let json: any;
    try {
      json = await res.json();
    } catch {
      throw new AIError('AI 服务返回了无法解析的响应');
    }
    const message = json?.choices?.[0]?.message;
    if (!message) throw new AIError('AI 服务响应中没有消息内容');
    return {
      role: 'assistant',
      content: message.content ?? '',
      ...(Array.isArray(message.tool_calls) && message.tool_calls.length ? { tool_calls: message.tool_calls } : {}),
    };
  }

  async chatStream(messages: AIMessage[], opts: ChatOptions = {}): Promise<AIMessage> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: this.headers(),
        body: this.body(messages, opts, true),
        signal: opts.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new AIError(`无法连接 AI 服务：${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) throw new AIError(await readError(res), res.status);
    if (!res.body) return this.chat(messages, opts);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    const toolCalls = new Map<number, StreamToolAccumulator>();

    const handleLine = (rawLine: string): void => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') return;
      let json: any;
      try {
        json = JSON.parse(data);
      } catch {
        return;
      }
      const delta = json?.choices?.[0]?.delta;
      if (!delta) return;
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        opts.onDelta?.(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const index = typeof tc.index === 'number' ? tc.index : toolCalls.size;
          const current = toolCalls.get(index) ?? { id: '', name: '', arguments: '' };
          if (typeof tc.id === 'string' && tc.id) current.id = tc.id;
          if (typeof tc.function?.name === 'string') current.name += tc.function.name;
          if (typeof tc.function?.arguments === 'string') current.arguments += tc.function.arguments;
          toolCalls.set(index, current);
        }
      }
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nlIndex: number;
        while ((nlIndex = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nlIndex).replace(/\r$/, '');
          buffer = buffer.slice(nlIndex + 1);
          handleLine(line);
        }
      }
      if (buffer.trim()) handleLine(buffer);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new AIError(`读取 AI 流式响应失败：${err instanceof Error ? err.message : String(err)}`);
    }

    const calls: AIToolCall[] = [...toolCalls.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, tc]) => tc.name)
      .map(([index, tc]) => ({
        id: tc.id || `call_${index}`,
        type: 'function' as const,
        function: { name: tc.name, arguments: tc.arguments || '{}' },
      }));

    const message: AIMessage = { role: 'assistant', content: content || (calls.length ? null : '') };
    if (calls.length) message.tool_calls = calls;
    return message;
  }
}