import en from '../../locale/en.json' with { type: 'json' };
import zh from '../../locale/zh.json' with { type: 'json' };
import type { IssueCode } from '../shared/protocol.ts';

type LocaleResource = {
  meta: { title: string };
  messages: typeof en.messages & Record<IssueCode, string>;
};

function clientDictionary({ meta: { title }, messages }: LocaleResource) {
  return {
    ...messages,
    title,
    connectHint: messages.connectHint.replace('{title}', () => title),
    bindHint: messages.bindHint.replace('{title}', () => title),
  };
}

export const words = { en: clientDictionary(en), zh: clientDictionary(zh) };
export type TextKey = keyof typeof words.en;
export type Translate = (key: TextKey) => string;

export function isTextKey(key: string): key is TextKey {
  return Object.hasOwn(words.en, key);
}
