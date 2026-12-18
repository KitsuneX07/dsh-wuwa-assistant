import { hitEnergy } from './energy.ts';
import { actions, isEnhancedBasic, nextBasic } from './actions.ts';
import type { CharacterModel, Modifier, HitEffect } from '../../../engine/model.ts';

export const havocRover: CharacterModel = {
  id: 1604,
  version: '3',
  modeledSequences: [1, 2, 3, 4, 5, 6],
  dataVersion: '3.8',
  resources: { 暗流: 100, resonance: 125, concerto: 100 },
  hitEnergy,
  validInitialState({ states, resources }) {
    return [...states].every(name => name === '暗涌' && resources.暗流.value > 0);
  },
  passives: ['变格', '拢音'],
  passiveCooldowns: ['拢音'],
  modifiers(action, { sequence, states, passives, debuffs }) {
    const result: Modifier[] = [];
    if (sequence >= 1 && action.damageType === 'resonanceSkill')
      result.push({ source: '弦外知机', stat: 'resonanceSkillBonus', value: 0.3 });
    if (states.has('暗涌') && passives.has('变格')) result.push({ source: '变格', stat: 'havocBonus', value: 0.2 });
    if (sequence >= 6 && states.has('暗涌')) result.push({ source: '暗涌潮升', stat: 'critRate', value: 0.25 });
    if (debuffs.has('尘声湮灭')) result.push({ source: '尘声湮灭', stat: 'havocResistance', value: -0.1 });
    return result;
  },
  afterHits(action, { sequence, states, passives, cooldowns }) {
    const effects: HitEffect[] = [];
    if (states.has('暗涌') && passives.has('拢音') && isEnhancedBasic(action) && !cooldowns.has('拢音'))
      effects.push({ type: 'energy', source: '拢音', amount: 1, cooldown: '拢音' });
    if (action.id === '强化普攻第五段') {
      if (sequence >= 3) effects.push({ type: 'heal', source: '声息涌动', missingHpRatio: 0.1 });
      if (sequence >= 5) effects.push({ type: 'additionalDamage', source: '万物寂听', ratio: 0.5 });
    }
    if (sequence >= 4 && (action.id === '灭音' || action.id === '临渊死寂'))
      effects.push({ type: 'debuff', source: '尘声湮灭' });
    return effects;
  },
  exhaustOnExpiry: { 暗涌: '暗流' },
  onEnter(name, { sequence }, reset) {
    if (name === '暗涌' && sequence >= 2) reset('resonanceSkill', '晦明如朔');
  },
  resolve({ resources, states, previous }) {
    const surge = states.has('暗涌');
    return {
      swapOut: resources.concerto.value === resources.concerto.max ? '唤声' : '切出',
      swapIn: '切入',
      intro: '化刹',
      jump: '起跳',
      dodge: '闪避',
      basicAttack: nextBasic(surge, previous),
      liberation: '临渊死寂',
      resonanceSkill: surge ? '破命' : '行刃',
      heavyAttack: surge ? '强化重击' : resources.暗流.value === resources.暗流.max ? '灭音' : '重击',
    };
  },
  check(action, { resources, states, previous }) {
    if (action === '起跳' && previous === '起跳') return { type: 'airborne' };
    if (action === '唤声' && resources.concerto.value < 100)
      return { type: 'insufficient_resource', resource: 'concerto', current: resources.concerto.value, required: 100 };
    if (states.has('暗涌')) return;
    const current = resources.暗流.value;
    if (action === '灭音' && current < 100)
      return { type: 'insufficient_resource', resource: '暗流', current, required: 100 };
  },
  actions,
};
