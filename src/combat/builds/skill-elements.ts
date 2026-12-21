import type { Element } from '../engine/model.ts';

/** Off-element direct skills also need panel bonuses and target resistances before a rotation is known. */
export function extraSkillElements(character: number): readonly { element: Element; bonus: string }[] {
  switch (character) {
    case 1309:
    case 1310:
      return [
        { element: 'spectro', bonus: '衍射伤害加成' },
        { element: 'havoc', bonus: '湮灭伤害加成' },
        { element: 'aero', bonus: '气动伤害加成' },
      ];
    default:
      return [];
  }
}
