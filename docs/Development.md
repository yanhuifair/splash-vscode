# 开发者文档

本地开发、自测命令、实现要点与 Marketplace 发布流程。面向使用者的文档见 [README.md](../README.md)。

## 日常开发

```bash
npm run dev
# 监视 src/**/*.ts 与 package.json：保存 → tsc 编译 → vsce 打包 → 安装到当前 VS Code
```

每次装完仍需重载扩展主机（`Developer: Reload Window`）。建议绑个快捷键，`keybindings.json`：

```jsonc
{ "key": "ctrl+cmd+r", "command": "workbench.action.reloadWindow" }
```

改完代码提交前跑 `npm run verify`（eslint + 编译 + 全部离线检查），比装完再去聊天里试快得多。

其它提示：

- 只验证单处改动时，按 F5 起 Extension Development Host 更快（改完 `Cmd+R` 重载，不必打包安装）。
- 用 Insiders / Cursor，或 PATH 里没有 `code`：执行 `Shell Command: Install 'code' command in PATH`，
  或设 `CODE_CLI` 指向本机 VS Code 可执行文件。`install.js` 也会自动探测常见安装位置。
- 打包产物统一在 `build/`（已 gitignore），根目录不散落 vsix。

## 自测

纯函数 / 本地假服务器的检查不联网，可随时跑；真实链路冒烟需要 splash 在跑。

```bash
npm run verify   # eslint + 编译 + 全部离线检查，提交前跑这一条
npm test         # 只跑编译 + 离线检查
npm run lint     # 只跑 eslint
```

| 命令 | 覆盖内容 | 需要 splash |
| --- | --- | --- |
| `npm run smoke` | 真实链路：health / models / tokenize / 流式 / 思考 / 工具调用 / 视觉 / PDF | 是 |
| `npm run smoke:openai` | 消息转换：图片 / PDF（data part）、工具结果、token 估算、模型显示名（纯函数） | 否 |
| `npm test` 内置检查 | Provider 配置组解析、secret 声明、组隔离 key、自定义 header、按模型思考强度优先级 | 否 |
| `npm run smoke:tools` | 工具调用清洗 + 参数修复耗时（纯函数） | 否 |
| `npm run smoke:slow` | 慢服务、错误分类、SSE 心跳、`stream_options` 与连接重置重试（本地假服务器） | 否 |
| `npm run smoke:timeouts` | 超时推导（纯函数） | 否 |

冒烟测试可换地址：

```bash
SPLASH_BASE_URL=http://127.0.0.1:8001 SPLASH_API_KEY=xxx npm run smoke
```

## 实现要点

### 接入方式

- 贡献点 `languageModelChatProviders`（`vendor: splash`）+ `vscode.lm.registerLanguageModelChatProvider`，
  即 VS Code 1.104+ 的稳定 Model Provider API；`engines.vscode` 锁 `^1.104.0`。
  `onStartupFinished` 让扩展在窗口启动后即可激活，状态栏和模型列表更早可用。
- 1.127+ 的 provider `configuration`（`options.configuration`）支持多个配置组；每组独立缓存地址、白名单、
  header、密钥、超时与 token 数，`secret: true` 的 `apiKey` 只参与组 key 哈希，不会写进日志。
- 模型元数据来自 `/v1/models` 的 `context_length`、`vision`、`input_modalities`、`reasoning.efforts`，
  用于填 VS Code 的 `maxInputTokens` / `capabilities`。
- 图标源文件是 `images/icon-master.png`（1024×1024，由 `AppIcon.icon` 在 Icon Composer 里导出），
  `npm run icon` 用 `sips -Z 512` 生成上架用的 `images/icon.png`；源文件和 `AppIcon.icon` 都在
  `.vscodeignore` 里，不进 vsix。provider 图标用 `languageModelChatProviders[].icon` 的
  `{ light, dark }` 形式指向同一张图。

### 思考内容的实现

- `resolveThinkingLevel` 的优先级：调用方 `modelOptions` > `splash.thinkingLevels[完整模型 ID]` >
  `splash.reasoningEffort`。`server` / `true` 不下发参数，`none` / `false` 明确关闭思考。
- 模型声明 `efforts` 时，只接受声明过的值和 `none`；其余在日志与诊断命令里说明忽略原因。
- 1.147+ 自动探测 `LanguageModelThinkingPart`（未在公开 d.ts 中声明）并使用原生思考块；
  老版本退化为 Markdown，标题不重复。

### 图片、PDF 与 token 估算

- `LanguageModelChatRequestMessage` → OpenAI 消息：工具结果转 `role: "tool"`，图片转 `image_url` 的 data URL，
  PDF（`application/pdf` 的 `LanguageModelDataPart`）转 splash 的 `{"type":"file"}` part。
- 图片 part 的 MIME 取自 `LanguageModelDataPart.mimeType`；认不出的二进制只留
  `[application/pdf 数据, N 字节]` 占位，不会把字节当文本塞进提示词。
- `provideTokenCount` 按 part 分别估算：工具结果、工具调用参数都计入；图片按 850 token / 张，
  PDF 按 850 token / 页（最多按 64 页估）；含媒体的消息跳过 `/tokenize`，避免把媒体算成 0。
  纯文本里 CJK 按 0.75 token / 字，其余按 4 字符 / token。结果用文本哈希缓存，
  `/tokenize` 失败后 60 秒内直接用估算。

### 工具调用

- 上报前先清洗：工具名必须出现在本次 `options.tools` 里（大小写 / 下划线差异自动对齐）；
  参数 JSON 被 `max_tokens` 截断时自动补全引号与括号；缺必需参数或完全重复的调用会被跳过。
- `splash.maxToolsPerRequest > 0` 时，工具数上限写进 `capabilities.toolCalling`，并在本地再截一次；
  VS Code 或第三方调用方忽略能力声明时也不会把上百个工具 schema 塞给本地模型。
- 不清洗的后果：VS Code 拿到残缺参数会在确认卡片 / 工具执行里抛
  `Cannot read properties of undefined (reading 'length')`，并留下永远 pending 的工具确认。
- 每条调用都写进 Output 面板 `Splash`：`↳ 工具 名字({…})`（必要时标注 `[参数被截断,已修复]`）；
  被跳过的写 `✗ 跳过工具调用 名字: 原因 | 原始参数 …`，方便复盘模型到底返回了什么。

### 超时与错误

- 三段超时 + `SplashTimeoutError`；`fetch` 里靠 `signal.aborted` 判断中断，
  不再把 `TimeoutError` / undici 的 `TypeError: fetch failed` 误判成连接失败。
- 非流式的 `/v1/models`、`/tokenize` 走同一套超时，不会被 600s 卡死。
- **连接层失败自动重试一次**（间隔 400ms，请求没发出去时安全）；400 且提到 `stream_options` 时
  去掉该字段重试。两者统一为最多 3 次请求，可叠加：连接重试后的第二次仍可能因
  `stream_options` 被 400 拒绝并再降级。重试都发生在响应正文之前，不会重复生成。
- `/status` 只用来推导超时：有上次结果时改为后台刷新，不再让每条消息都等它。
- 截断提示只在 `max_tokens >= 256` 的真实生成里显示：VS Code 生成会话标题之类的小请求只有几十 token，
  同样会 `finish=length`，把提示写进去会被当成会话标题。

## 发布到 Microsoft Marketplace

VS Code 商店发布使用 `vsce`。推荐用 GitHub Actions + Trusted Publishing（OIDC），不再保存长期 PAT；Azure DevOps 全局 PAT 会在 2026-12-01 退役。

首次准备：

1. 在 Visual Studio Marketplace 管理页创建 publisher。当前使用的 ID 是 `fairyan`，创建后不可修改。
2. 在该 publisher 的 **Trusted Publishing** 中添加策略：
   - Repository owner：`yanhuifair`
   - Repository：`splash-vscode`
   - Workflow：`publish.yml`
   - Environment：留空
3. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 添加 `VSCE_PUBLISHER=<publisher ID>`。
4. 本地 `package.json` 保持 `publisher: local`。CI 的优先级是手动输入 `publisher` > `VSCE_PUBLISHER` > 默认 `fairyan`，避免开发版和商店版 ID 混用。

发布方式：

先把 `package.json` 的 `version` 升到新版本号，再打 tag：

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

或在 Actions 手动运行 **Publish VS Code Extension**。勾选 `dry_run` 只打包并上传 VSIX，不发布商店。

如果 OIDC 返回 `The requested publisher doesn't exist`，先确认 publisher 已在 Marketplace 创建并验证，且 Trusted Publishing policy 已创建。临时发布可先在 GitHub Actions Secrets 添加 `VSCE_PAT`（Azure DevOps `Marketplace` 的 `Manage` scope）；工作流会优先使用 `VSCE_PAT`，没有该 secret 时才使用 OIDC。

