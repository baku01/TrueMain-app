import type { ActionKey, Conditions, DamageAttacker, Ranks } from '~/utils/damage'

/** Physical, magic and true damage before resistances. */
type Raw = [physical: number, magic?: number, pure?: number]
interface At {
  /** Attack damage at this level. No case has bonus AD or AP. */
  ad: number
  /** Position of the rank in the lists below: 0 is rank 1. */
  r: number
  level: number
  /** Maximum health of the target. */
  health: number
}
export interface PatchCase {
  id: number
  /** Base and growth in Data Dragon's order: health, armor, magic resist, AD, attack speed, then its ratio. */
  stats: [number, number, number, number, number, number, number, number, number, number, number]
  conditions?: Conditions
  attack?: (ad: number, level: number) => Raw
  lines: Partial<Record<ActionKey, (at: At) => Raw>>
  /** Level 11. */
  combo?: { keys: ActionKey[], ranks: Partial<Ranks>, attacker?: Partial<DamageAttacker>, raw: (ad: number) => Raw }
}

// Darius starts with three stacks. Each hit refreshes them and adds one, with no bonus AD.
const bleed = (level: number) => 4 * (13 + level - 1)

// Numbers of the 16.24 files, written out by hand from each spell.
export const cases: Record<string, PatchCase> = {
  Ezreal: {
    id: 81,
    stats: [600, 102, 24, 4.2, 33, 1.1, 60, 3.75, 0.625, 2.5, 0.625],
    lines: {
      Q: ({ ad, r }) => [[20, 45, 70, 95, 120][r]! + 1.3 * ad],
      E: ({ r }) => [0, [80, 130, 180, 230, 280][r]],
      R: ({ r }) => [0, [350, 600, 850][r]],
    },
    // The attack detonates the third rank of W.
    combo: { keys: ['W', 'AA'], ranks: { W: 3 }, raw: ad => [ad, 190] },
  },
  Garen: {
    id: 86,
    stats: [690, 98, 38, 4.2, 32, 1.55, 69, 4.5, 0.625, 3.65, 0.625],
    lines: {
      Q: ({ ad, r }) => [[30, 60, 90, 120, 150][r]! + 1.5 * ad],
      E: ({ ad, r, level }) => {
        // Seven spins, plus one per 25% attack speed from levels: 0, 14, 32 and 62%.
        const spins = level === 18 ? 9 : level === 11 ? 8 : 7
        const spin = 1.25 * ([4, 7, 10, 13, 16][r]! + [0.4, 0.43, 0.46, 0.49, 0.52][r]! * ad)
        // From the seventh on, 25% less armor: 33 becomes 24.75.
        return [6 * spin + (spins - 6) * spin * 1.33 / 1.2475]
      },
      R: ({ r }) => [0, 0, [125, 200, 275][r]],
    },
    combo: { keys: ['Q', 'AA'], ranks: { Q: 5 }, raw: ad => [150 + 1.5 * ad + ad] },
  },
  Ahri: {
    id: 103,
    stats: [590, 104, 21, 4.2, 30, 1.3, 53, 3, 0.668, 2.2, 0.625],
    lines: {
      Q: ({ r }) => [0, [35, 60, 85, 110, 135][r], [35, 60, 85, 110, 135][r]],
      // One flame at full damage, two at 40%.
      W: ({ r }) => [0, 1.8 * [40, 60, 80, 100, 120][r]!],
      E: ({ r }) => [0, [80, 120, 160, 200, 240][r]],
      R: ({ r }) => [0, [75, 125, 175][r]],
    },
    combo: { keys: ['E', 'Q'], ranks: { E: 5, Q: 5 }, raw: () => [0, 240 + 135, 135] },
  },
  Thresh: {
    id: 412,
    // His armor has no growth in the file.
    stats: [620, 120, 33, 0, 30, 1.55, 54, 2.2, 0.625, 3.5, 0.625],
    lines: {
      Q: ({ r }) => [0, [100, 150, 200, 250, 300][r]],
      E: ({ r }) => [0, [65, 110, 155, 200, 245][r]],
      R: ({ r }) => [0, [200, 350, 500][r]],
    },
    // Fully charged: 1.7 per soul and 210% AD at rank 5.
    combo: { keys: ['AA'], ranks: { E: 5 }, attacker: { conditions: { souls: 40 } }, raw: ad => [ad, 1.7 * 40 + 2.1 * ad] },
  },
  Darius: {
    id: 122,
    stats: [652, 114, 37, 5.2, 32, 2.05, 64, 5, 0.625, 1, 0.625],
    conditions: { blade: true, bleedStacks: 3 },
    attack: (ad, level) => [ad + bleed(level)],
    lines: {
      Q: ({ ad, r, level }) => [[50, 80, 110, 140, 170][r]! + [1, 1.1, 1.2, 1.3, 1.4][r]! * ad + bleed(level)],
      W: ({ ad, r, level }) => [[1.4, 1.45, 1.5, 1.55, 1.6][r]! * ad + bleed(level)],
      R: ({ r, level }) => [bleed(level), 0, [125, 250, 375][r]! * 1.6],
    },
    // E leaves 60% of Thresh's 33 armor for the bleed.
    combo: { keys: ['E', 'R'], ranks: { E: 5, R: 2 }, raw: () => [bleed(11) * 1.33 / 1.198, 0, 250 * 1.6] },
  },
  Ashe: {
    id: 22,
    stats: [610, 101, 26, 4.6, 33, 1.1, 59, 3, 0.658, 3, 0.658],
    lines: {
      W: ({ r }) => [[60, 95, 130, 165, 200][r]!],
      R: ({ r }) => [0, [200, 400, 600][r]],
    },
    // Five arrows share 130% AD.
    combo: {
      keys: ['Q', 'AA'], ranks: { Q: 5 },
      attacker: { initial: [{ key: 'focus', stacks: 4, remaining: 4 }] }, raw: ad => [1.3 * ad],
    },
  },
  Syndra: {
    id: 134,
    stats: [583, 100, 25, 4, 30, 1.3, 54, 2.9, 0.658, 2, 0.625],
    lines: {
      Q: ({ r }) => [0, [90, 125, 160, 195, 230][r]],
      // Levels alone give 85 splinters at 18, past the 60 that add 12% true damage.
      W: ({ r, level }) => [0, [70, 100, 130, 160, 190][r], level === 18 ? 0.12 * 190 : 0],
      E: ({ r }) => [0, [60, 95, 130, 165, 200][r]],
      R: ({ r }) => [0, 3 * [80, 120, 160][r]!],
    },
    combo: { keys: ['E', 'Q'], ranks: { E: 5, Q: 5 }, raw: () => [0, 200 + 230] },
  },
  Brand: {
    id: 63,
    stats: [570, 105, 24, 4.2, 30, 1.3, 57, 3, 0.681, 2, 0.625],
    // Each isolated spell applies one full Blaze burn for 2% of the target's maximum health.
    lines: {
      Q: ({ r, health }) => [0, [70, 100, 130, 160, 190][r]! + 0.02 * health],
      W: ({ r, health }) => [0, [75, 120, 165, 210, 255][r]! + 0.02 * health],
      E: ({ r, health }) => [0, [55, 80, 105, 130, 155][r]! + 0.02 * health],
      R: ({ r, health }) => [0, [100, 175, 250][r]! + 0.02 * health],
    },
  },
  Tristana: {
    id: 18,
    stats: [640, 102, 30, 4, 33, 1.1, 60, 3.4, 0.656, 1.5, 0.694],
    lines: {
      W: ({ r }) => [0, [70, 105, 140, 175, 210][r]],
      E: ({ r }) => [[60, 85, 110, 135, 160][r]!],
      R: ({ r }) => [0, [225, 275, 325][r]],
    },
    combo: { keys: ['W', 'R'], ranks: { W: 5, R: 2 }, raw: () => [0, 210 + 275] },
  },
  Leona: {
    id: 89,
    stats: [646, 101, 38, 4.8, 32, 2.05, 60, 3, 0.625, 2.9, 0.625],
    lines: {
      Q: ({ ad, r }) => [ad, [10, 35, 60, 85, 110][r]],
      W: ({ r }) => [0, [55, 85, 115, 145, 175][r]],
      E: ({ r }) => [0, [50, 90, 130, 170, 210][r]],
      R: ({ r }) => [0, [150, 225, 300][r]],
    },
    combo: { keys: ['E', 'Q'], ranks: { E: 5, Q: 5 }, raw: ad => [ad, 210 + 110] },
  },
  Lux: {
    id: 99,
    stats: [580, 99, 21, 5.2, 30, 1.3, 54, 3.3, 0.669, 3, 0.625],
    lines: {
      // 30 at level 1 and 10 more on each level.
      P: ({ level }) => [0, 20 + 10 * level],
      Q: ({ r }) => [0, [80, 120, 160, 200, 240][r]],
      E: ({ r }) => [0, [65, 115, 165, 215, 265][r]],
      R: ({ r }) => [0, [300, 400, 500][r]],
    },
    combo: { keys: ['Q', 'AA'], ranks: { Q: 5 }, raw: ad => [ad, 240 + 130] },
  },
  Vayne: {
    id: 67,
    stats: [580, 98, 23, 4.6, 33, 1.1, 60, 2.35, 0.658, 2.8, 0.67],
    conditions: { wall: true },
    lines: {
      Q: ({ ad, r }) => [ad + [0.85, 0.95, 1.05, 1.15, 1.25][r]! * ad],
      // 4% of 620 health is below the floor of 40.
      W: ({ r, health }) => [0, 0, Math.max([40, 55, 70, 85, 100][r]!, [0.04, 0.055, 0.07, 0.085, 0.1][r]! * health)],
      // The wall adds 150% of the hit.
      E: ({ r }) => [2.5 * [50, 85, 120, 155, 190][r]!],
    },
    combo: { keys: ['AA', 'AA', 'AA'], ranks: { W: 5 }, raw: ad => [3 * ad, 0, 0.1 * 1673] },
  },
  Ryze: {
    id: 13,
    stats: [620, 124, 22, 4.7, 32, 1.3, 55, 3, 0.658, 2.11, 0.625],
    lines: {
      Q: ({ r }) => [0, [75, 95, 115, 135, 155][r]],
      W: ({ r }) => [0, [60, 90, 120, 150, 180][r]],
      E: ({ r }) => [0, [60, 90, 120, 150, 180][r]],
    },
    // Rank 2 of R amplifies Q on Flux by 70%.
    combo: { keys: ['E', 'Q'], ranks: { E: 4, Q: 5, R: 2 }, raw: () => [0, 150 + 155 * 1.7] },
  },
  TwistedFate: {
    id: 4,
    stats: [604, 108, 24, 4.35, 30, 1.3, 52, 2.5, 0.625, 2.5, 0.651],
    lines: {
      Q: ({ r }) => [0, [60, 105, 150, 195, 240][r]],
      // The gold card turns the whole attack into magic damage.
      W: ({ ad, r }) => [0, [15, 22.5, 30, 37.5, 45][r]! + ad],
      E: ({ r }) => [0, [65, 90, 115, 140, 165][r]],
    },
    combo: { keys: ['W', 'AA'], ranks: { W: 5 }, attacker: { conditions: { card: 'Red' } }, raw: ad => [ad, 90 + ad] },
  },
  Caitlyn: {
    id: 51,
    stats: [580, 107, 27, 4.7, 33, 1.1, 62, 3.8, 0.681, 4, 0.625],
    lines: {
      Q: ({ ad, r }) => [[50, 95, 140, 185, 230][r]! + [1.25, 1.45, 1.65, 1.85, 2.05][r]! * ad],
      E: ({ r }) => [0, [80, 130, 180, 230, 280][r]],
      R: ({ r }) => [[300, 475, 650][r]!],
    },
    // The net grants a Headshot: 60% AD, and 10% more from level 7.
    combo: { keys: ['E', 'AA'], ranks: { E: 5 }, raw: ad => [1.7 * ad, 280] },
  },
  Maokai: {
    id: 57,
    stats: [665, 109, 35, 5.2, 32, 2.05, 64, 3.3, 0.8, 2.125, 0.695],
    lines: {
      Q: ({ r, health }) => [0, [75, 120, 165, 210, 255][r]! + [0.025, 0.03, 0.035, 0.04, 0.045][r]! * health],
      W: ({ r }) => [0, [60, 85, 110, 135, 160][r]],
      E: ({ r }) => [0, [50, 75, 100, 125, 150][r]],
      R: ({ r }) => [0, [150, 225, 300][r]],
    },
    combo: { keys: ['Q', 'AA'], ranks: { Q: 5 }, raw: ad => [ad, 255 + 0.045 * 1673] },
  },
  Nasus: {
    id: 75,
    stats: [650, 104, 34, 4.7, 32, 2.05, 67, 4, 0.638, 3.48, 0.638],
    conditions: { nasusStacks: 100 },
    lines: {
      Q: ({ ad, r }) => [[30, 50, 70, 90, 110][r]! + ad + 100],
      // The impact, then five pulses of a tenth of these totals.
      E: ({ r }) => [0, [50, 80, 110, 140, 170][r]! + 5 * [10, 16, 22, 28, 34][r]!],
      R: ({ r, health }) => [0, 15 * [0.03, 0.04, 0.05][r]! * health],
    },
    combo: { keys: ['Q', 'AA'], ranks: { Q: 5 }, raw: ad => [110 + ad + 100 + ad] },
  },
}
