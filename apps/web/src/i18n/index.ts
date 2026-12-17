import { zhCN, type MessageKey, type Messages } from './zh-CN';

/**
 * 国际化入口：所有界面文案统一通过 t() 读取。
 * 第一版仅内置简体中文语言包，后续语言只需补充 Messages 并在 LOCALES 中注册。
 */
const LOCALES: Record<string, Messages> = {
  'zh-CN': zhCN,
};

let currentLocale = 'zh-CN';

export function setLocale(locale: string): void {
  if (LOCALES[locale]) currentLocale = locale;
}

export function getLocale(): string {
  return currentLocale;
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const dict = LOCALES[currentLocale] ?? zhCN;
  let text: string = dict[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

export type { MessageKey };