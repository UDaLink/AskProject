# AI 服务配置

问项通过**统一的 OpenAI 兼容协议**（`POST {baseUrl}/chat/completions`）调用大模型。你只需要在「系统设置 → AI 服务」中填写自己的 Base URL、API Key 和模型名，内置常见服务商预设，一键切换即可。

- API Key 只保存在本机浏览器（`localStorage`），不会随同步上传，也不会发送给除你配置的服务商以外的任何地方。
- 未配置 AI 时，人员、项目、资料等本地功能全部可用；右侧 AI 抽屉会提示先完成配置。

## 内置预设

| 预设 | Base URL | 默认模型 | 获取 API Key |
| --- | --- | --- | --- |
| 豆包（火山方舟） | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seed-1-6-250615` | [火山方舟控制台](https://console.volcengine.com/ark) |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | [DeepSeek 开放平台](https://platform.deepseek.com/) |
| Kimi（月之暗面） | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` | [Moonshot 开放平台](https://platform.moonshot.cn/) |
| 通义千问（阿里云百炼） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | [百炼控制台](https://bailian.console.aliyun.com/) |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | [OpenAI Platform](https://platform.openai.com/) |
| Ollama（本地模型） | `http://localhost:11434/v1` | `qwen2.5:7b` | 无需 Key |

> 模型名会随服务商更新而变化，以控制台实际可用的模型或推理接入点 ID 为准；「自定义」预设可填写任意 OpenAI 兼容服务（如 one-api、new-api、硅基流动、Azure OpenAI 兼容网关等）。

## 需要模型具备的能力

| 功能 | 需要的能力 | 说明 |
| --- | --- | --- |
| 对话查询与汇总 | 工具调用（Function Calling）+ 流式输出 | 模型通过只读工具按需查询本地的人员、项目与统计信息 |
| 文本资料录入（PDF / DOCX / XLSX / CSV / MD / TXT） | JSON 结构化输出 | 本地解析文本后交给模型抽取人员档案候选 |
| 图片资料录入（简历截图等） | 视觉（多模态）输入 | 图片以 data URL 发送给模型 |

如果所选模型不支持工具调用或视觉，对应功能会报错提示，不影响其他功能。你可以为不同用途分别切换预设。

## 使用步骤

1. 打开「系统设置 → AI 服务」。
2. 选择服务商预设（或「自定义」），按需修改 Base URL、模型名，粘贴 API Key。
3. 点击「测试连接」，成功后点击「保存」。
4. 点击顶栏右侧的「AI 助手」打开抽屉，即可开始对话或上传资料。

## 对话能做什么

- **汇总与统计**：例如「现在团队有多少人？」「按部门统计一下人数」「我有哪些进行中的项目？」
- **筛选与查找**：例如「找出所有在『官网改版』项目里担任后端的同学」「谁有 3 年以上测试经验？」
- **资料录入**：在抽屉里用回形针上传简历、人员名单等文件，AI 会整理成「录入草稿」，逐字段展示新增或更新内容，确认后才写入系统；写入前自动保存快照，可在「系统设置 → 数据与历史」回滚。

## 隐私说明

- 对话内容、工具返回的数据片段、资料解析文本/图片会发送到**你自己配置的 AI 服务商**，请阅读其隐私政策。
- 端到端加密只作用于 WebDAV 同步数据，不改变 AI 请求的传输路径（请求由浏览器直接发往 AI 服务商）。
- 使用本地 Ollama 时，所有 AI 请求都不出本机。