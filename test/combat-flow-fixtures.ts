import { readFileSync } from 'node:fs';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { roleKeyFor } from '../src/host/combat/service.ts';
import type { settle } from '../src/host/combat/index.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import type { CompactHit } from '../src/shared/combat/service.ts';
import { combatTool } from '../src/host/tools/combat.ts';
import { text } from './combat-service-fixtures.ts';

// ---------------------------------------------------------------------------------------------
// Stage 13: compact ordered moves/actions -> derived verified instances (13.1 / 13.2)
const REAL_FLOW_FIXTURE = JSON.parse(
  readFileSync(new URL('./combat-moves-real-3.8-zh.json', import.meta.url), 'utf8'),
) as {
  Qingxiao: { id: number; name: string; version: string; lang: string; data: unknown };
  Daniya: { id: number; name: string; version: string; lang: string; data: unknown };
};

export const CHAIN_FLOW_FIXTURE = JSON.parse(
  readFileSync(new URL('./combat-flow-moves-3.8-zh.json', import.meta.url), 'utf8'),
) as {
  Zhezhi: { id: number; name: string; version: string; lang: string; data: unknown };
  Lingyang: { id: number; name: string; version: string; lang: string; data: unknown };
};

export const flowNanoka: NanokaLookup = {
  character(id) {
    if (id === 1413) return REAL_FLOW_FIXTURE.Qingxiao;
    if (id === 1211) return REAL_FLOW_FIXTURE.Daniya;
    if (id === 1105) return CHAIN_FLOW_FIXTURE.Zhezhi;
    if (id === 1104) return CHAIN_FLOW_FIXTURE.Lingyang;
    return undefined;
  },
  weapon() {
    return undefined;
  },
  sonata() {
    return undefined;
  },
};

export function flowRole(name: string): CombatRole {
  return { roleKey: roleKeyFor(['flow', name]), roleName: '玩家', rows: [] };
}

export function applied(
  effect: { applied: boolean; rule?: { definitionId: string }; value: number },
  definitionId: string,
) {
  return effect.applied && effect.rule?.definitionId === definitionId;
}

export function entryEffects(report: ReturnType<typeof settle>, entryId: string, definitionId: string) {
  const entry = report.entries.find(item => item.entryId === entryId);
  return entry?.effects.filter(effect => applied(effect, definitionId)) ?? [];
}

export function mainFlowHits(offset: Partial<CompactHit> = {}): CompactHit[] {
  return [
    { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'daniya-outro' },
    { id: 'qingxiao-intro', ownerId: 1413, action: 'intro', step: 'qingxiao-intro' },
    { id: 'hit1', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit1' },
    {
      id: 'offset',
      ownerId: 1413,
      action: 'apply',
      effect: '集谐·偏移',
      basis: '清宵技能为敌人附加集谐·偏移',
      step: 'offset',
      ...offset,
    },
    { id: 'hit2', ownerId: 1413, move: '普攻·弦剑第二段伤害', step: 'hit2' },
    { id: 'moning-intro', ownerId: 1209, action: 'intro', step: 'moning-intro' },
    { id: 'qingxiao-reintro', ownerId: 1413, action: 'intro', step: 'qingxiao-reintro' },
    { id: 'hit3', ownerId: 1413, move: '普攻·弦剑第三段伤害', step: 'hit3' },
  ];
}

export function blindRotation() {
  const hits: CompactHit[] = [
    { id: 'outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐' },
    { id: 'intro', ownerId: 1413, action: 'intro' },
    { id: 'first', ownerId: 1413, move: '普攻·弦剑第一段伤害', displayHits: true },
    { id: 'offset', ownerId: 1413, action: 'apply', effect: '集谐·偏移', basis: '清宵技能为敌人附加集谐·偏移' },
    { id: 'second', ownerId: 1413, move: '普攻·弦剑第二段伤害', displayHits: true },
    { id: 'leave', ownerId: 1209, action: 'switch' },
    { id: 'return', ownerId: 1413, action: 'switch' },
    { id: 'last', ownerId: 1413, move: '普攻·弦剑第一段伤害', displayHits: true },
  ];
  return { cycle: { durationSeconds: 30, repeat: 1, hits } };
}

export function guestCombat(home: string, lookup?: NanokaLookup) {
  const tool = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw Error('unexpected credential write');
      },
      async deleteRecord() {
        throw Error('unexpected credential deletion');
      },
    },
    text,
    { home, nanoka: lookup },
  );
  const exec = { signal: new AbortController().signal };
  return (args: Record<string, unknown>) => tool.execute(args, exec);
}
