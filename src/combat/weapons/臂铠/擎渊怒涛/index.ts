// Nanoka 3.8 zh/weapon/21040015.json. The static panel owns param[0] Energy Regen.
export function 擎渊怒涛(rank: number) {
  const value = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21040015,
    source: '擎渊怒涛',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '擎渊怒涛·技能后普攻',
        hitTypes: ['resonanceSkill'],
        stat: 'basicBonus',
        value,
        max: 1,
        seconds: 8,
      },
      {
        key: '擎渊怒涛·普攻后技能',
        hitTypes: ['basic'],
        stat: 'resonanceSkillBonus',
        value,
        max: 1,
        seconds: 8,
      },
    ],
  } as const;
}
