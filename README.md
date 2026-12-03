# Splash for VS Code

[![VS Code 1.104+](https://img.shields.io/badge/VS%20Code-1.104%2B-007ACC?logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com/) ![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

[English](https://github.com/yanhuifair/splash-vscode/blob/main/README.en.md) · **中文**

把本地 `splash serve` 接入 VS Code 的聊天模型体系：模型选择器里出现 `Splash` 分组，其它扩展也能用 `vscode.lm.selectChatModels({ vendor: 'splash' })` 调用它。

仓库：[yanhuifair/splash-vscode](https://github.com/yanhuifair/splash-vscode)

## 特性

- 流式输出、思考内容（`reasoning_content`）、工具调用（function calling）。
- 图片输入（视觉模型）与 PDF 输入（模型支持视觉时）。
- 多配置组：不同组可连接不同的 `splash serve`，模型列表、缓存与密钥互不串组。
- API Key 由 VS Code 安全存储，或写入系统钥匙串，避免明文落在 `settings.json`。
- 状态栏实时显示服务与模型状态，配套诊断与管理命令。
- 三段独立超时，按 `/status` 的实时状态自动推导，不需要手动调数字。

> 前置条件：splash 已在本地运行；VS Code ≥ 1.104（Model Provider API 稳定版）。配置组需 1.127+；原生思考块在 1.147+ 自动探测。

## 目录

- [快速开始](#快速开始)
- [使用](#使用)
- [配置](#配置)
- [命令](#命令)
- [超时策略](#超时策略)
- [常见问题](#常见问题)
- [更多文档](#更多文档)
- [许可证](#许可证)

## 快速开始

### 1. 启动 splash

```bash
splash serve --model unsloth/Qwen3.8-27B-GGUF:UD-Q4_K_M
# 默认监听 127.0.0.1:8000；换端口 --port 8001；需要鉴权 --api-key xxx
```

### 2. 安装扩展

在扩展面板搜索 **Splash Local Model Provider** 安装；也可以从
[Marketplace 页面](https://marketplace.visualstudio.com/items?itemName=fairyan.splash-model-provider)
点 Install，或用命令行：

```bash
code --install-extension fairyan.splash-model-provider
```

想从源码编译安装（`npm install && npm run install-ext`），步骤见
[开发者文档](https://github.com/yanhuifair/splash-vscode/blob/main/docs/Development.md)。

### 3. 重载并使用

命令面板执行 `Developer: Reload Window`，聊天面板里选 `Splash` 分组下的模型。
状态栏会显示 `Splash · <模型名>`，点它可以检查服务状态。

## 使用

### 模型选择

1. 模型选择器里选 `Splash` 分组下的模型；看不到就先执行 `Splash: 刷新模型列表`。
   同一个模型的量化档和上下文放在名字右侧（`Qwen3.8-27B · Q4_K_M · 32k`），不用展开 tooltip 就能区分。
2. Agent / 工具模式下模型被标记为支持工具调用，VS Code 会把工具列表一并发给 splash
   （不想要就关 `splash.enableTools`）。

### 思考内容（reasoning_content）

- 默认**不显示**（`splash.reasoningMode: off`）。思考内容即使以原生块呈现也会参与生成；
  `stream` / `final` 在旧版 VS Code 里只能当正文文本留在会话历史，下一轮再发给模型，白烧上下文。
  本地模型上下文本来就紧，所以默认关掉。
- 想看就切 `stream`（实时流式）或 `final`（结尾一次性显示）。VS Code 1.147+ 会自动使用原生可折叠思考块，
  旧版退化为 Markdown 引用块，且 `**思考过程**` 标题只出现一次。
- `final` 模式把整段思考放在正文**之前**，不会跑到回答后面。
- 按模型覆盖强度用 `splash.thinkingLevels`，见[设置项](#设置项)。

### 图片与 PDF

- 视觉模型可直接接收图片；PDF 以 data URL 的 `file` part 发给 splash，由模型支持视觉时识别。
- 工具结果里附带的图片 / PDF 会紧跟一条 `user` 消息带上去，不会因为 `role: "tool"` 只收字符串而丢失。

### 状态栏

请求期间变成 `$(sync~spin) Splash · 等待响应` / `生成中`：本地模型首字慢时，
能立刻分清「在加载权重」还是「扩展没反应」。失败则显示 `$(error) Splash · 请求失败` 十秒，
点一下直接查服务状态。生成结束回到当前模型名（最近真正用过的那个）。

## 配置

### API Key 优先级

配置组的 `apiKey` > 系统钥匙串（`Splash: 设置 API Key`）> `splash.apiKey` 明文设置。
明文设置会随 Settings Sync 同步，建议优先用前两种。

### 配置组（推荐）

VS Code 1.127+ 可在「管理模型」里为 Splash 添加任意多个配置组，分别连接不同的 `splash serve`：

1. 聊天模型选择器 → 齿轮 → **Manage Language Models** → Add Models → 选 **Splash**。
2. 填写组名，并在配置里设置：

| 字段 | 作用 |
| --- | --- |
| `url` | 该组的 splash 地址，优先于 `splash.baseUrl` |
| `models` | 完整模型 ID 白名单；留空则使用服务返回的全部模型 |
| `headers` | 模型发现与聊天请求都带上的自定义 header（反代 / 网关鉴权） |
| `apiKey` | 对应 `--api-key`，由 VS Code 安全存储，优先于钥匙串和 `splash.apiKey` |

每组的模型列表、超时推导、token 缓存和 `/tokenize` 冷却都是**独立**的；请求会回到该模型所属的地址和密钥，不会串组。
`Splash: 管理 Splash 模型` 命令（齿轮入口）保留作旧版本兼容。

### 设置项

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `splash.baseUrl` | `http://127.0.0.1:8000` | 对应 `splash serve --host/--port`；末尾的 `/v1` 会被自动去掉 |
| `splash.apiKey` | `""` | 对应 `splash serve --api-key`。明文设置，建议改用钥匙串命令或配置组的 `apiKey` |
| `splash.headers` | `{}` | 所有请求附带的自定义 HTTP header；配置组里的 `headers` 优先 |
| `splash.modelFilter` | `""` | 逗号分隔关键词，只保留模型 ID 命中的模型 |
| `splash.maxOutputTokens` | `8192` | 单次回复上限，同时从上下文里预留 |
| `splash.temperature` | `null` | `null` = 用服务端默认值 |
| `splash.reasoningEffort` | `server` | `none` / `minimal` / `low` / `medium` / `high` / `xhigh`；`server` = 不下发该参数 |
| `splash.thinkingLevels` | `{}` | 按完整模型 ID 覆盖思考强度；`true` = 服务端默认、`false` = 关闭思考。优先级高于全局设置，低于调用方显式参数 |
| `splash.reasoningMode` | `off` | 思考内容显示方式：`off` 不显示（默认） / `stream` 实时流式 / `final` 结尾一次性。见[思考内容](#思考内容reasoning_content) |
| `splash.serverTokenizer` | `true` | 用 splash `/tokenize` 精确统计 token（否则按字符估算） |
| `splash.enableTools` | `true` | 是否声明支持工具调用。小模型在 Agent 模式被上百个工具压垮时，关掉它比调超时更有效 |
| `splash.maxToolsPerRequest` | `0` = 不限制 | 单请求最多下发多少个工具。`>0` 时同时写入模型能力声明并在本地截断工具列表 |
| `splash.connectTimeoutMs` | `0` = 跟随服务 | 等服务端开始应答（响应头），详见[超时策略](#超时策略) |
| `splash.idleTimeoutMs` | `0` = 跟随服务 | 流式回复相邻两块数据的最大间隔，详见[超时策略](#超时策略) |
| `splash.requestTimeoutMs` | `0` = 不限制 | 总上限交给 `splash serve --request-timeout` |
| `splash.showStatusBar` | `true` | 状态栏指示器 |

## 命令

| 命令 | 作用 |
| --- | --- |
| `Splash: 刷新模型列表` | 重新读 `/v1/models`，刷新聊天模型选择器 |
| `Splash: 检查本地服务状态` | 探测 `/health` 与模型列表，结果输出到提示和 Output 面板 `Splash` 频道 |
| `Splash: 设置 API Key(存系统钥匙串)` | 把 `--api-key` 写进系统钥匙串，不再明文落在 `settings.json`（留空回车即清除） |
| `Splash: 管理 Splash 模型` | 统一入口：检查服务 / 诊断模型 / 设置 Key / 刷新模型 / 日志 / 设置。也出现在模型选择器的齿轮菜单里 |
| `Splash: 诊断模型` | 输出配置来源、VS Code 模型列表、直接 `/health` + `/v1/models` 探测结果和思考强度策略到 `Splash` 频道 |
| `Splash: 打开日志` | 打开 Output 面板 `Splash` 频道（排查看这里最快） |

## 超时策略

一次请求的超时被拆成三段，三项设置的语义一致：**`0` = 跟随服务（默认）、`-1` = 关闭该项、`>0` = 手动固定毫秒数**。
推导依据是 splash `/status` 的实时状态：

| 段 | 含义 | 跟随服务时怎么算 |
| --- | --- | --- |
| `connect` | 服务端开始应答（响应头） | 就绪 30s；`weights.released/restoring` 180s；每个排队请求（admission.waiting + scheduler.queued）+15s；上限 15min |
| `idle` | 流式回复相邻两块数据的间隔 | 取历史请求平均耗时 `latency.http_request` 的 5 倍，限 5–30 分钟 |
| `total` | 整条请求上限 | 不限制，交给 `splash serve --request-timeout`；服务端到期返回 504，扩展原样报状态码 + 响应体 |

- 拿不到 `/status` 时用兜底值：connect 120s、idle 600s。
- 推导结果打在 Output 面板 `Splash`：`超时 connect=… idle=… total=…`，可核对是否符合预期。
- 想改行为优先调 splash 参数（`--idle-release`、`--request-timeout`、`--queue-size`），而不是在 VS Code 里填数字。
- 超时后扩展会顺带探一次 `/health`，明确区分「在线但慢 / 正在加载模型」和「真的没启动」。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 模型列表为空 / 状态栏 `Splash` 带斜杠 | splash 未启动或端口不对，执行 `Splash: 检查本地服务状态` |
| 中文界面里选不到模型 | 命令面板执行 `Splash: 刷新模型列表`；仍不行看 Output 面板 `Splash` 的报错 |
| 401 | Key 要和 `--api-key` 一致（splash 除 `/health`、`/ready` 外都要鉴权）。优先检查配置组的 `apiKey`，其次钥匙串，最后 `splash.apiKey`；超时提示里会直接点出是 401 而不是「服务没启动」 |
| 状态栏出现 `$(warning)` | 服务暂时连不上，显示的是上次成功加载的模型列表（不再被清空）；恢复后图标自动变回 `$(cpu)` |
| 思考强度没生效 | 执行 `Splash: 诊断模型`，核对模型 ID 是否和 `splash.thinkingLevels` 的 key 完全一致、值是否被模型 `efforts` 支持；`none` 和布尔 `false` 会明确关闭思考 |
| 服务端报 `unknown field stream_options` | 不用管：400 且提到 `stream_options` 时会自动去掉它重试；与连接重试叠加时最多发 3 次请求，代价是拿不到 usage |
| 气泡完全空白 | 模型什么都没返回时会补一句提示（带 `finish` 原因），不再让你对着空气猜；详情看 `Splash: 打开日志` |
| 服务刚启动时第一次请求报连接失败 | 已自动重试一次（间隔 400ms，请求没发出去时重试是安全的）；仍失败说明端口没监听，执行 `Splash: 检查本地服务状态` |
| 服务在线但响应慢，却提示「无法连接 splash」 | 三段超时各自独立，且超时后会探 `/health` 区分「在线但慢」和「真没启动」。见[超时策略](#超时策略) |
| 超时该由谁决定？ | 默认全交给服务：三项都是 `0`，总时长不限制，由 `splash serve --request-timeout`（默认 `none` = 永不过期）决定；服务端到期返回 504，扩展原样报状态码 + 响应体 |
| 第一次请求特别慢 | splash 默认 `--idle-release 10m`，空闲 10 分钟后卸载权重，下次请求要重新加载；此时 connect 会推导成 180s。想让机器一直待命就 `splash serve --idle-release off` |
| 工具确认卡在 `N confirmations pending` | 开 Output 面板 `Splash` 看那轮返回了哪些调用。小模型常给空参数 / 未知工具名，把卡片渲染坏或让执行抛 `Cannot read properties of undefined (reading 'length')`，确认一直挂到会话中止；现在这类调用会被跳过并写明原因 |
| 会话标题变成 `_回复在 32 tokens 处被截断…_` | 那是 VS Code 的标题小请求（几十 token）被提示污染，已修；若仍异常，重载窗口后复现并贴 `Splash` 频道日志 |
| Agent 模式每轮 prompt 38k+ tokens、102 个工具 | 工具 schema 占大头，本地小模型容易被压垮。少开 MCP / 工具，设 `splash.maxToolsPerRequest`（如 16）截断工具列表，或把 `splash.reasoningEffort` 设为 `low` 降低每轮耗时 |

## 更多文档

贡献者文档（本地开发、自测命令、实现要点、Marketplace 发布流程）见 [docs/Development.md](https://github.com/yanhuifair/splash-vscode/blob/main/docs/Development.md)。

## 许可证

MIT
