import en from '../../../locale/wuwa-db/en.json' with { type: 'json' };
import zh from '../../../locale/wuwa-db/zh.json' with { type: 'json' };

type Dictionary = typeof en;
type Message = keyof Dictionary['text'];

export type DbText = (key: Message, values?: Record<string, string | number>) => string;

const dictionaries = { en, zh } satisfies Record<'en' | 'zh', Dictionary>;

export function dbLocale(locale: string) {
  const dictionary = dictionaries[locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'];
  const t: DbText = (key, values) => {
    const message = dictionary.text[key];
    return values === undefined
      ? message
      : message.replace(/\{(\w+)\}/g, (token, name: string) => String(values[name] ?? token));
  };
  return { dictionary, t };
}
