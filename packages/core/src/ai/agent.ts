import type { AIClient, AIMessage, AIToolDef } from './client';

export interface AgentTool {
  definition: AIToolDef;
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface RunAgentOptions {
  client: AIClient;
  systemPrompt: string;
  history: AIMessage[];
  tools?: AgentTool[];
  maxSteps?: number;
  onDelta?: (chunk: string) => void;
  onToolCall?: (info: { name: string; args: Record<string, unknown> }) => void;
  signal?: AbortSignal;
}

export interface RunAgentResult {
  reply: string;
  /** 本轮新产生的 assistant / tool 消息（不含 system 与输入历史） */
  newMessages: AIMessage[];
  toolNames: string[];
}

export function contentToText(content: AIMessage['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join('');
  }
  return '';
}

/** 运行带工具调用的对话循环，直到模型给出最终文本回复。 */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  const tools = opts.tools ?? [];
  const defs = tools.map((t) => t.definition);
  const toolMap = new Map(tools.map((t) => [t.definition.function.name, t]));
  const messages: AIMessage[] = [{ role: 'system', content: opts.systemPrompt }, ...opts.history];
  const produced: AIMessage[] = [];
  const toolNames: string[] = [];
  const maxSteps = opts.maxSteps ?? 6;

  for (let step = 0; step < maxSteps; step++) {
    const res = await opts.client.chatStream(messages, {
      tools: defs.length ? defs : undefined,
      onDelta: opts.onDelta,
      signal: opts.signal,
    });
    messages.push(res);
    produced.push(res);

    if (res.tool_calls?.length) {
      for (const call of res.tool_calls) {
        const tool = toolMap.get(call.function.name);
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.function.arguments || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
        } catch {
          args = {};
        }
        toolNames.push(call.function.name);
        opts.onToolCall?.({ name: call.function.name, args });
        let result: unknown;
        if (!tool) {
          result = { error: `未知工具：${call.function.name}` };
        } else {
          try {
            result = await tool.execute(args);
          } catch (err) {
            result = { error: err instanceof Error ? err.message : String(err) };
          }
        }
        const toolMessage: AIMessage = {
          role: 'tool',
          tool_call_id: call.id,
          name: call.function.name,
          content: JSON.stringify(result),
        };
        messages.push(toolMessage);
        produced.push(toolMessage);
      }
      continue;
    }

    return { reply: contentToText(res.content), newMessages: produced, toolNames };
  }

  // 超过工具调用步数：要求模型不再调用工具，直接给出总结
  const finalRes = await opts.client.chatStream(messages, { onDelta: opts.onDelta, signal: opts.signal });
  produced.push(finalRes);
  return { reply: contentToText(finalRes.content), newMessages: produced, toolNames };
}