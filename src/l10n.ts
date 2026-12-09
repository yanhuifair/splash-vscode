/**
 * 运行时字符串本地化的统一入口。
 *
 * 扩展主机里走 `vscode.l10n`:VS Code 按显示语言自动选 l10n/bundle.l10n.<locale>.json,
 * 用户切换 VS Code 语言即切换扩展语言。Node 自检脚本直接 require 编译产物、没有 vscode
 * 环境,此时回退成「按参数替换占位符后原样返回」,纯逻辑模块因此不必依赖 vscode。
 */

type L10nArgs = Record<string, string | boolean | number> | number[] | string[];

type Localizer = {
  t(message: string, ...args: L10nArgs[]): string;
};

/** 与 vscode.l10n 相同的占位符语义:{name} 取对象参数,{0} 取位置参数。 */
function formatTemplate(message: string, args: L10nArgs[]): string {
  let out = message;
  for (const arg of args) {
    if (Array.isArray(arg)) {
      out = out.replace(/\{(\d+)\}/g, (match, index: string) => String(arg[Number(index)] ?? match));
    } else {
      for (const [key, value] of Object.entries(arg)) {
        out = out.split(`{${key}}`).join(String(value));
      }
    }
  }
  return out;
}

function loadLocalizer(): Localizer {
  try {
    // 自检脚本 require 编译产物时没有 vscode 模块,这里会抛错走回退分支。
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vscode = require('vscode') as { l10n?: Localizer };
    if (vscode.l10n) {
      return vscode.l10n;
    }
  } catch {
    // Node 环境:用源码里的英文原文。
  }
  return { t: (message: string, ...args: L10nArgs[]) => formatTemplate(message, args) };
}

export const l10n = loadLocalizer();
