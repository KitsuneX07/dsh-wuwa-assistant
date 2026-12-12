import en from '../../../locale/tools/en.json' with { type: 'json' };
import zh from '../../../locale/tools/zh.json' with { type: 'json' };
import { asRecord } from '../../shared/protocol.ts';

export type Text = typeof en;
export function toolText(locale = Intl.DateTimeFormat().resolvedOptions().locale): Text {
  return locale.toLowerCase().startsWith('zh') ? zh : en;
}

export const target = {
  oneOf: [{ type: 'string' }, { type: 'integer' }],
};

export function isTarget(value: unknown): value is string | number {
  return typeof value === 'string'
    ? Boolean(value.trim())
    : typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function fields(raw: unknown, properties: Record<string, unknown>, error: string) {
  const args = asRecord(raw);
  if (!args || Object.keys(args).some(key => !Object.hasOwn(properties, key))) throw new Error(error);
  return args;
}

export function output(properties: Record<string, unknown>, required: string[]) {
  return {
    schema: {
      type: 'object',
      properties: { ...properties, notices: { type: 'array', items: { type: 'string' } } },
      required: [...required, 'notices'],
      additionalProperties: false,
    },
    render(_args: unknown, value: unknown) {
      return [{ type: 'text' as const, text: JSON.stringify(value) }];
    },
  };
}
