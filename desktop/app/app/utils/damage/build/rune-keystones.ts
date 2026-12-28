// The keystones that change over a fight. Values and calculations are those of
// CommunityDragon 16.24 game/perks.cdtb.bin.json (Perks/Styles/...); what the
// file leaves to the script is from https://wiki.leagueoflegends.com/en-us/ and
// the rune's name. The rotation applies them: nothing here keeps state.

/** ByCharLevelInterpolation: linear from level 1 to 18. */
const byLevel = (from: number, to: number, level: number) => from + (to - from) * (level - 1) / 17

export const conqueror = {
  maxStacks: 12,
  duration: 5,
  /** Ticks of one cast grant again only this long after (TimeUntilNextStackFromSameSpell). */
  sameCastInterval: 4,
  /** Adaptive force: 0.6 attack damage or 1 ability power each. The curve between the ends is the script's, taken linear. */
  forcePerStack: (level: number) => byLevel(1.8, 4, level),
  /** A ranged champion's basic attack grants one stack, everything else two (perks.json 8010). */
  stacksFor: (basicAttack: boolean, ranged: boolean) => basicAttack && ranged ? 1 : 2,
}

export const lethalTempo = {
  maxStacks: 6,
  duration: 6,
  // The ranged values are the calculations' (ASPerStack × 0.8, NoteDamage × 0.667), which the wiki
  // measures too: the data values the tooltip prints (4%, 6 to 24) are not what is dealt.
  attackSpeedPerStack: (ranged: boolean) => ranged ? 0.06 * 0.8 : 0.06,
  /** The bolt of an attack at full stacks, adaptive; `bonusAttackSpeed` as a fraction. */
  bolt: (level: number, ranged: boolean, bonusAttackSpeed: number) =>
    byLevel(9, 30, level) * (ranged ? 0.667 : 1) * (1 + bonusAttackSpeed),
}

export const hailOfBlades = {
  attacks: 3,
  /** The longest pause between two of them. */
  duration: 3,
  cooldown: 10,
  attackSpeed: (ranged: boolean) => ranged ? 0.6 : 0.9,
  /** True damage on each of the three. */
  damage: (level: number, bonusAttackDamage: number, abilityPower: number) =>
    byLevel(2, 20, level) + 0.12 * bonusAttackDamage + 0.1 * abilityPower,
}

export const firstStrike = {
  /** Seconds from the first hit in which damage counts. */
  duration: 3,
  /** True damage added, of the damage after mitigation. */
  amplification: 0.07,
  /** The bonus lands this long after the damage it comes from (wiki: missile travel). */
  travel: 0.4,
}

/** The resistances of Aftershock for its 2.5 s; its blast is in `rune-resolve`. */
export const aftershock = {
  duration: 2.5,
  /** Armor or magic resist gained, from the bonus of that stat at the trigger; the cap is on the whole gain. */
  resistance: (level: number, bonusResist: number) => Math.min(byLevel(80, 150, level), 45 + 0.75 * bonusResist),
}

