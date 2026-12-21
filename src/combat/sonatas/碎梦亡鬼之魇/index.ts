// Nanoka 3.8 zh/sonata.json. One-piece set, activated only by the wearer's Hack shift.
export function 碎梦亡鬼之魇(pieces: number) {
  if (pieces < 1) return;
  return {
    id: 32,
    source: '碎梦亡鬼之魇',
    pieces,
    version: '1',
    dataVersion: '3.8',
    trigger: ['applyTuneShift'],
    appliedTuneShift: '骇破·偏移',
    stats: [
      { stat: 'basicBonus', value: 0.35 },
      { stat: 'heavyBonus', value: 0.35 },
    ],
    seconds: 15,
  } as const;
}
