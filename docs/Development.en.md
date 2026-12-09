# Developer Documentation

Local development, self checks, implementation notes and the Marketplace release flow. User documentation lives in [README.en.md](../README.en.md).

## Daily Development

```bash
npm run dev
# Watches src/**/*.ts and package.json: save -> tsc compile -> vsce package -> install into current VS Code
```

After each install, reload the extension host (`Developer: Reload Window`). A keybinding helps:

```jsonc
{ "key": "ctrl+cmd+r", "command": "workbench.action.reloadWindow" }
```

Before committing, run `npm run verify` (eslint + compile + offline checks). It is much faster than installing the extension and trying it in chat.

Other tips:

- For a single change, press F5 to start the Extension Development Host. Reload with `Cmd+R` without packaging and installing.
- If `code` is not on PATH, or you use Insiders / Cursor, run `Shell Command: Install 'code' command in PATH` or set `CODE_CLI` to your VS Code executable. `install.js` also auto-detects common install locations.
- Packages are written to `build/` and ignored by git, so the repository root stays clean.

## Self Checks

Pure-function and local fake-server checks do not require a running splash service. Real smoke tests do.

```bash
npm run verify   # eslint + compile + all offline checks; run this before committing
npm test         # compile + offline checks only
npm run lint     # eslint only
```

| Command | Coverage | Requires splash |
| --- | --- | --- |
| `npm run smoke` | Real path: health / models / tokenize / streaming / thinking / tool calls / vision / PDF | Yes |
| `npm run smoke:openai` | Message conversion: image / PDF data parts, tool results, token estimation, model display names | No |
| Built into `npm test` | Provider group parsing, secret declaration, group-isolated keys, custom headers, thinking-level priority | No |
| `npm run smoke:tools` | Tool-call sanitization and argument repair timing | No |
| `npm run smoke:slow` | Slow servers, error classification, SSE heartbeats, `stream_options` and connection-reset retries | No |
| `npm run smoke:timeouts` | Timeout inference | No |

Smoke tests can point at another URL:

```bash
SPLASH_BASE_URL=http://127.0.0.1:8001 SPLASH_API_KEY=xxx npm run smoke
```

## Implementation Notes

### Provider Wiring

- The extension contributes `languageModelChatProviders` (`vendor: splash`) and calls `vscode.lm.registerLanguageModelChatProvider`,
  the stable Model Provider API introduced in VS Code 1.104. `engines.vscode` is pinned to `^1.104.0`.
  `onStartupFinished` activates the extension after window startup so the status bar and model list appear earlier.
- VS Code 1.127+ provider `configuration` (`options.configuration`) supports multiple groups. Each group caches address, whitelist,
  headers, secrets, timeouts, and token counts independently. The `secret: true` `apiKey` participates only in the group-key hash and is never logged.
- Model metadata comes from `/v1/models`: `context_length`, `vision`, `input_modalities`, and `reasoning.efforts`,
  which are mapped to VS Code's `maxInputTokens` and `capabilities`.
- The icon master is `images/icon-master.png` (1024x1024, exported from `AppIcon.icon` in Icon Composer);
  `npm run icon` runs `sips -Z 512` to produce the shipping `images/icon.png`. The master and `AppIcon.icon`
  are listed in `.vscodeignore`, so neither lands in the vsix. The provider icon uses
  `languageModelChatProviders[].icon` in `{ light, dark }` form pointing to the same image.

### Thinking Implementation

- `resolveThinkingLevel` priority: caller `modelOptions` > `splash.thinkingLevels[full model ID]` >
  `splash.reasoningEffort`. `server` / `true` does not send the parameter; `none` / `false` explicitly disables thinking.
- If a model declares `efforts`, only declared values and `none` are sent. Unsupported values are ignored with a reason in logs and diagnostics.
- VS Code 1.147+ auto-detects `LanguageModelThinkingPart` (not declared in the public d.ts) and uses native thinking blocks;
  older versions fall back to Markdown without repeating the heading.

### Images, PDF, and Token Estimation

- `LanguageModelChatRequestMessage` is converted to OpenAI messages: tool results become `role: "tool"`, images become `image_url` data URLs,
  and PDFs from `application/pdf` `LanguageModelDataPart` values become splash `{"type":"file"}` parts.
- Image MIME types come from `LanguageModelDataPart.mimeType`. Unrecognized binary data becomes a placeholder such as
  `[application/pdf 数据, N 字节]` instead of being inserted as text.
- `provideTokenCount` estimates by part. Tool results and tool-call arguments are counted. Images are estimated at 850 tokens each,
  PDFs at 850 tokens per page up to 64 pages. Messages containing media skip `/tokenize` to avoid counting media as zero.
  Plain text estimates CJK at 0.75 tokens per character and other text at 4 characters per token. Results are cached by text hash,
  and after `/tokenize` fails the estimate is used for 60 seconds.

### Tool Calls

- Tool calls are sanitized before being reported. Tool names must appear in the current `options.tools`;
  case and underscore differences are aligned automatically. JSON arguments truncated by `max_tokens` are repaired by closing quotes and braces;
  calls missing required fields or exactly duplicated are skipped.
- When `splash.maxToolsPerRequest > 0`, the limit is written into `capabilities.toolCalling` and the list is also truncated locally.
  This protects local models even when VS Code or third-party callers ignore the capability declaration.
- Without sanitization, VS Code can receive malformed arguments, throw
  `Cannot read properties of undefined (reading 'length')` in confirmation cards or tool execution, and leave tool confirmations pending forever.
- Every call is logged to the `Splash` Output panel: `↳ 工具 name({…})`, with `[参数被截断,已修复]` when needed.
  Skipped calls are logged as `✗ 跳过工具调用 name: reason | raw arguments …`, making it easy to inspect what the model returned.

### Timeouts and Errors

- Three timeout segments plus `SplashTimeoutError`; inside `fetch`, `signal.aborted` determines interruption kind,
  avoiding false positives from `TimeoutError` or undici's `TypeError: fetch failed`.
- Non-streaming `/v1/models` and `/tokenize` requests share the same timeout logic and are not stuck on a 600s default.
- Connection-layer failures are retried once after 400ms when the request has not been sent. On 400 errors mentioning `stream_options`,
  the field is removed and the request retried. Both paths are unified into at most 3 requests and can stack: after a connection retry,
  the second request may still receive a `stream_options` 400 and downgrade. All retries happen before response body delivery, so generation is not duplicated.
- `/status` is used only for timeout inference. If a previous result exists, it is refreshed in the background instead of blocking every message.
- Truncation notices are shown only for real generations with `max_tokens >= 256`. VS Code title requests use a few dozen tokens and also return
  `finish=length`; adding the notice there can pollute the chat title.

## Publish to the VS Code Marketplace

Publishing uses `vsce`. The recommended path is GitHub Actions with Trusted Publishing (OIDC), so no long-lived Personal Access Token needs to be stored. Global Azure DevOps PATs are retired on December 1, 2026.

First-time setup:

1. Create a publisher on the Visual Studio Marketplace management page. The publisher ID used here is `fairyan`; it cannot be changed after creation.
2. Add a **Trusted Publishing** policy to that publisher:
   - Repository owner: `yanhuifair`
   - Repository: `vscode-splash`
   - Workflow: `publish.yml`
   - Environment: empty
3. In GitHub repository **Settings → Secrets and variables → Actions → Variables**, add `VSCE_PUBLISHER=<publisher ID>`.
4. Keep `package.json` at `publisher: local` for local installs. CI resolves the publisher with this precedence: manual workflow input `publisher` > `VSCE_PUBLISHER` > default `fairyan`.

Publish a tagged version:

Bump `version` in `package.json` first, then tag:

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

Or run **Publish VS Code Extension** manually from GitHub Actions. Checking `dry_run` packages and uploads the VSIX artifact without publishing it to the Marketplace.

If OIDC returns `The requested publisher doesn't exist`, confirm the publisher has been created and verified in the Marketplace, and that a Trusted Publishing policy exists. For a temporary publish, add a `VSCE_PAT` secret in GitHub Actions (Azure DevOps `Marketplace` > `Manage` scope); the workflow prefers `VSCE_PAT` when present and falls back to OIDC.

