import * as vscode from 'vscode';
import { l10n } from './l10n';
import { SplashClient } from './client';
import { errorMessage, SplashModelProvider, type RequestState } from './provider';

const VENDOR = 'splash';
const API_KEY_SECRET = 'splash.apiKey';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel('Splash');
  const log = (message: string) => output.appendLine(`[${new Date().toISOString()}] ${message}`);
  const provider = new SplashModelProvider(log);

  // apiKey 优先用系统钥匙串里的值:settings.json 是明文的,还会被 Settings Sync 同步走。
  provider.setApiKey((await context.secrets.get(API_KEY_SECRET)) ?? '');

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 40);
  status.command = 'splash.checkServer';

  let state: RequestState = 'idle';
  let failedTimer: ReturnType<typeof setTimeout> | undefined;
  const FAILED_BADGE_MS = 10_000;

  const render = () => {
    if (!vscode.workspace.getConfiguration('splash').get<boolean>('showStatusBar', true)) {
      status.hide();
      return;
    }
    // 生成中优先:本地模型首字慢,不提示的话会以为扩展没反应。
    if (state === 'failed') {
      status.text = l10n.t('$(error) Splash · Request failed');
      status.tooltip = l10n.t('{error} — click to check the server status (normal display returns in 10 seconds)', { error: provider.error ?? l10n.t('The last request failed') });
      status.show();
      return;
    }
    if (state !== 'idle') {
      status.text = state === 'waiting' ? l10n.t('$(sync~spin) Splash · Waiting for response') : l10n.t('$(sync~spin) Splash · Generating');
      status.tooltip = l10n.t('Talking to splash. A slow first token usually means weights are loading or the request is queued; see the Splash Output channel.');
      status.show();
      return;
    }
    const models = provider.currentModels;
    const error = provider.error;
    const current = provider.lastModel ?? models[0];
    if (models.length === 0) {
      if (error) {
        status.text = '$(circle-slash) Splash';
        status.tooltip = l10n.t('Splash not connected: {error}', { error });
      } else {
        status.text = '$(debug-disconnect) Splash';
        status.tooltip = l10n.t('Splash is connected but no model matches (check splash.modelFilter).');
      }
    } else {
      const more = models.length > 1 ? ` (+${models.length - 1})` : '';
      status.text = `${provider.isStale ? '$(warning)' : '$(cpu)'} Splash · ${current.name}${more}`;
      const header = provider.isStale ? l10n.t('Service is temporarily unreachable; showing the last result: {error}\n', { error: error ?? l10n.t('The last request failed') }) : '';
      status.tooltip =
        header +
        models.map((model) => l10n.t('{name} · input {input} / output {output}', { name: model.name, input: model.maxInputTokens, output: model.maxOutputTokens })).join('\n');
    }
    status.show();
  };

  context.subscriptions.push(
    output,
    status,
    provider.onDidChangeLanguageModelChatInformation(() => render()),
    provider.onDidChangeRequestState((next) => {
      if (failedTimer) {
        clearTimeout(failedTimer);
        failedTimer = undefined;
      }
      state = next;
      if (next === 'failed') {
        failedTimer = setTimeout(() => {
          state = 'idle';
          render();
        }, FAILED_BADGE_MS);
      }
      render();
    }),
    { dispose: () => failedTimer && clearTimeout(failedTimer) },
    vscode.lm.registerLanguageModelChatProvider(VENDOR, provider),
    vscode.commands.registerCommand('splash.openLog', () => output.show(true)),
    vscode.commands.registerCommand('splash.refreshModels', async () => {
      const models = await provider.refresh(false);
      render();
      if (models.length) {
        void vscode.window.showInformationMessage(l10n.t('Splash: loaded {count} models; pick them in the chat model picker.', { count: models.length }));
      }
    }),
    vscode.commands.registerCommand('splash.setApiKey', async () => {
      const existing = (await context.secrets.get(API_KEY_SECRET)) ?? '';
      const value = await vscode.window.showInputBox({
        title: l10n.t('Splash: Set API Key'),
        prompt: existing
          ? l10n.t('A key is already stored in the system keychain. Enter a new value to overwrite; leave empty to clear.')
          : l10n.t('Matches splash serve --api-key. Stored in the system keychain, not in settings.json.'),
        password: true,
        ignoreFocusOut: true,
        placeHolder: existing ? l10n.t('(leave empty and press Enter = clear)') : l10n.t('Leave empty if you did not set --api-key')
      });
      if (value === undefined) {
        return;
      }
      const trimmed = value.trim();
      if (trimmed) {
        await context.secrets.store(API_KEY_SECRET, trimmed);
      } else {
        await context.secrets.delete(API_KEY_SECRET);
      }
      provider.setApiKey(trimmed);
      log(trimmed ? l10n.t('API Key saved to the system keychain') : l10n.t('Cleared the API Key from the system keychain'));
      await provider.refresh(false);
      render();
      void vscode.window.showInformationMessage(
        trimmed ? l10n.t('Splash: API Key saved (system keychain).') : l10n.t('Splash: API Key cleared; falling back to the splash.apiKey setting.')
      );
    }),
    vscode.commands.registerCommand('splash.manage', async () => {
      const actions: { label: string; detail: string; command: string; argument?: string }[] = [
        { label: l10n.t('Check local server status'), detail: l10n.t('Probe /health and refresh the model list'), command: 'splash.checkServer' },
        { label: l10n.t('Diagnose models'), detail: l10n.t('Print config source, model list, and thinking policy'), command: 'splash.diagnoseModels' },
        { label: l10n.t('Set API Key'), detail: l10n.t('Store in the system keychain, not settings.json'), command: 'splash.setApiKey' },
        { label: l10n.t('Refresh model list'), detail: l10n.t('Reload /v1/models'), command: 'splash.refreshModels' },
        { label: l10n.t('Open log'), detail: l10n.t('Splash channel in the Output panel'), command: 'splash.openLog' },
        { label: l10n.t('Open settings'), detail: l10n.t('Filter settings by @splash'), command: 'workbench.action.openSettings', argument: '@splash' }
      ];
      const choice = await vscode.window.showQuickPick(actions, {
        title: l10n.t('Splash · Manage model provider'),
        placeHolder: l10n.t('Choose an action')
      });
      if (choice) {
        await vscode.commands.executeCommand(choice.command, ...(choice.argument ? [choice.argument] : []));
      }
    }),
    vscode.commands.registerCommand('splash.diagnoseModels', async () => {
      output.show(true);
      output.appendLine(`[${new Date().toISOString()}] --- Diagnostics ---`);
      for (const line of provider.diagnosticLines()) {
        output.appendLine(line);
      }
      try {
        const all = await vscode.lm.selectChatModels();
        const ours = all.filter((model) => model.vendor === VENDOR);
        output.appendLine(l10n.t('VS Code returned {total} models, {ours} from Splash:', { total: all.length, ours: ours.length }));
        for (const model of ours) {
          output.appendLine(`  - ${model.id} (${model.name})`);
        }
      } catch (error) {
        output.appendLine(l10n.t('Failed to read the VS Code model list: {error}', { error: errorMessage(error) }));
      }

      const settings = provider.currentSettings();
      const client = new SplashClient(
        settings.baseUrl,
        settings.apiKey || undefined,
        { connectMs: 5_000, idleMs: 5_000, totalMs: 10_000 },
        settings.headers
      );
      try {
        output.appendLine(`/health: ${(await client.health()) ? l10n.t('ok') : l10n.t('not ready')}`);
      } catch (error) {
        output.appendLine(l10n.t('/health failed: {error}', { error: errorMessage(error) }));
      }
      try {
        const models = await client.listModels();
        output.appendLine(l10n.t('/v1/models: {count} models', { count: models.length }));
        for (const model of models.slice(0, 20)) {
          output.appendLine(`  - ${model.id}`);
        }
        if (models.length > 20) {
          output.appendLine(l10n.t('  ... and {count} more', { count: models.length - 20 }));
        }
      } catch (error) {
        output.appendLine(l10n.t('/v1/models failed: {error}', { error: errorMessage(error) }));
      }
      output.appendLine('--- End Diagnostics ---');
    }),
    vscode.commands.registerCommand('splash.checkServer', async () => {
      const settings = provider.currentSettings();
      try {
        const healthy = await new SplashClient(
          settings.baseUrl,
          settings.apiKey || undefined,
          await provider.currentTimeouts(settings),
          settings.headers
        ).health();
        const models = await provider.refresh(true);
        render();
        const detail = models.map((model) => model.name).join(', ') || l10n.t('none');
        void vscode.window.showInformationMessage(
          l10n.t('Splash @ {url} · {state} · models: {detail}', { url: settings.baseUrl, state: healthy ? l10n.t('healthy') : l10n.t('not ready'), detail })
        );
      } catch (error) {
        render();
        void vscode.window.showErrorMessage(`Splash: ${errorMessage(error)}`);
      }
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('splash')) {
        void provider.refresh(true).then(render);
      }
    })
  );

  void provider.refresh(true).then(render);
}

export function deactivate(): void {
  // subscriptions are disposed by the extension host
}
