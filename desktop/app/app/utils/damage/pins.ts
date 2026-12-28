/**
 * Durations of the patch files that our code repeats as literals: the repeat
 * windows of `champions/activation.ts` and the ceilings of the starting marks
 * in `initial.ts`. If the file moves, only what relies on the copy is refused.
 * Champion, script, DataValue, seconds (one, or one per rank) and what it holds:
 * a button whose repeat depends on it, or the key of a starting mark.
 */
export type Pin = readonly [champion: number, script: string, name: string, seconds: number | readonly number[], use: string]

export const pins: readonly Pin[] = [
  [4, 'Destiny', 'RecastDuration', [6, 8, 10], 'R'],
  [40, 'HowlingGale', 'MaxDuration', 3, 'Q'],
  [85, 'KennenLightningRush', 'DurationAsBall', 2, 'E'],
  [99, 'LuxLightStrikeKugel', 'SlowZoneDuration', 5, 'E'],
  [110, 'VarusQ', 'MaxChannelDuration', 4, 'Q'],
  [115, 'ZiggsW', 'BombDuration', 4, 'W'],
  [412, 'ThreshQ', 'TauntLength', 1.5, 'Q'],
  [497, 'RakanE', 'RecastWindow', 5, 'E'],
  [518, 'NeekoW', 'CloneDuration', 3, 'W'],
  [888, 'RenataQ', 'RootDuration', 1, 'Q'],
  [902, 'MilioW', 'ZoneDuration', 6, 'W'],
  [13, 'RyzeE', 'DebuffDuration', 4, 'flux'],
  [22, 'AshePassive', 'SlowDuration', 2, 'frost'],
  [22, 'AsheQ', 'StackDuration', 4, 'focus'],
  [32, 'AmumuP', 'DebuffDuration', 3, 'curse'],
  [67, 'VayneSilveredBolts', 'DebuffDuration', 3.5, 'vayne'],
  [81, 'EzrealW', 'DetonationTimeout', 4, 'ezreal'],
  [85, 'KennenPassive', 'MarkDuration', 6, 'marks'],
  [99, 'LuxIlluminationPassive', 'DebuffDuration', 6, 'lux'],
  [110, 'VarusW', 'DebuffDuration', 6, 'blight'],
  [113, 'SejuaniE', 'StackDuration', 5, 'freeze'],
  [117, 'LuluE', 'PixOnEnemyDuration', 4, 'pixAway'],
  [161, 'VelkozPassive', 'Duration', 7, 'research'],
  [201, 'BraumPassive', 'StackDuration', 4, 'braum'],
  [711, 'VexP', 'GloomDuration', 6, 'gloom'],
  [888, 'RenataPassive', 'PassiveDuration', 6, 'renata'],
]
