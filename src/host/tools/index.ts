import type { Credentials } from '../grant.ts';
import { combatTool } from './combat.ts';
import { characterTool } from './characters.ts';
import { toolText } from './common.ts';
import { scoreTool } from './score.ts';

export const inject = ['tools', 'credentials'];

interface ToolContext {
  credentials: Credentials;
  effect(setup: () => () => void): void;
  tools: {
    register(tool: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
      output: Record<string, unknown>;
      execute(args: unknown, exec: { signal: AbortSignal }): Promise<unknown>;
    }): () => void;
  };
}

export function apply(ctx: ToolContext) {
  const text = toolText();
  ctx.effect(() => ctx.tools.register(characterTool(ctx.credentials, text)));
  ctx.effect(() => ctx.tools.register(scoreTool(text)));
  ctx.effect(() => ctx.tools.register(combatTool(text, ctx.credentials)));
}
