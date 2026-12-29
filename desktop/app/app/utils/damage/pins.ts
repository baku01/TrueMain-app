/**
 * Durations of the patch files that our code repeats as literals: the repeat
 * windows of `champions/activation.ts` and the ceilings of the starting marks
 * in `initial.ts`. If the file moves, only what relies on the copy is refused.
 * Champion, script, DataValue (or a field of the spell itself, such as its channel), seconds (one, or one per rank) and what it holds:
 * a button whose repeat depends on it, or the key of a starting mark.
 */
export type Pin = readonly [champion: number, script: string, name: string, seconds: number | readonly number[], use: string]

export const pins: readonly Pin[] = [
  [4, 'Destiny', 'RecastDuration', [6, 8, 10], 'R'],
  [7, 'LeblancW', 'SnapbackTimeAllowed', 4, 'W'],
  [14, 'SionQ', 'mChannelDuration', 2, 'Q'],
  [14, 'SionW', 'ShieldDuration', 6, 'W'],
  [14, 'SionR', 'mChannelDuration', 8, 'R'],
  [40, 'HowlingGale', 'MaxDuration', 3, 'Q'],
  [50, 'SwainE', 'RootDuration', 1.5, 'E'],
  [59, 'JarvanIVCataclysm', 'WallDuration', 3.5, 'R'],
  [64, 'LeeSinWOne', 'W1ReactivateTime', 3, 'W'],
  [64, 'LeeSinEOne', 'ReactivateTime', 3, 'E'],
  [79, 'GragasQ', 'BarrelMaxDuration', 4, 'Q'],
  [85, 'KennenLightningRush', 'DurationAsBall', 2, 'E'],
  [99, 'LuxLightStrikeKugel', 'SlowZoneDuration', 5, 'E'],
  [110, 'VarusQ', 'MaxChannelDuration', 4, 'Q'],
  [115, 'ZiggsW', 'BombDuration', 4, 'W'],
  [412, 'ThreshQ', 'TauntLength', 1.5, 'Q'],
  [497, 'RakanE', 'RecastWindow', 5, 'E'],
  [518, 'NeekoW', 'CloneDuration', 3, 'W'],
  [888, 'RenataQ', 'RootDuration', 1, 'Q'],
  [902, 'MilioW', 'ZoneDuration', 6, 'W'],
  [11, 'MasterYiPassive', 'StackDuration', 4, 'doubleStrike'],
  [13, 'RyzeE', 'DebuffDuration', 4, 'flux'],
  [22, 'AshePassive', 'SlowDuration', 2, 'frost'],
  [22, 'AsheQ', 'StackDuration', 4, 'focus'],
  [24, 'JaxPassive', 'BuffDuration', 2.5, 'relentless'],
  [24, 'JaxR', 'PassiveFallOffTime', 2.5, 'lantern'],
  [29, 'TwitchDeadlyVenomMarker', 'Duration', 6, 'venom'],
  [32, 'AmumuP', 'DebuffDuration', 3, 'curse'],
  [34, 'FlashFrost', 'SlowDuration', 3, 'iced'],
  [67, 'VayneSilveredBolts', 'DebuffDuration', 3.5, 'vayne'],
  [69, 'CassiopeiaQ', 'PoisonDuration', 3, 'poisoned'],
  [81, 'EzrealW', 'DetonationTimeout', 4, 'ezreal'],
  [85, 'KennenPassive', 'MarkDuration', 6, 'marks'],
  [91, 'TalonPassive', 'StackDuration', 6, 'wounds'],
  [99, 'LuxIlluminationPassive', 'DebuffDuration', 6, 'lux'],
  [110, 'VarusW', 'DebuffDuration', 6, 'blight'],
  [113, 'SejuaniE', 'StackDuration', 5, 'freeze'],
  [117, 'LuluE', 'PixOnEnemyDuration', 4, 'pixAway'],
  [120, 'HecarimRapidSlash', 'BuffDuration', 8, 'rampage'],
  [145, 'KaisaPassive', 'PDuration', 4, 'plasma'],
  [161, 'VelkozPassive', 'Duration', 7, 'research'],
  [201, 'BraumPassive', 'StackDuration', 4, 'braum'],
  [234, 'ViegoQ', 'MarkDuration', 4, 'ruined'],
  [254, 'ViW', 'MarkerBuffDuration', 4, 'denting'],
  [711, 'VexP', 'GloomDuration', 6, 'gloom'],
  [887, 'GwenQ', 'BuffDuration', 6, 'snippy'],
  [888, 'RenataPassive', 'PassiveDuration', 6, 'renata'],
  [893, 'AuroraPassive', 'DebuffDuration', 4, 'abjuration'],
]
