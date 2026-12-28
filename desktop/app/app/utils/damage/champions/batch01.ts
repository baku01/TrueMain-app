import type { Kit } from './rule'
import { lucian, neeko, orianna, veigar, xerath } from './batch01-casters'
import { amumu, blitzcrank, leona, malphite, nautilus } from './batch01-frontline'
import { caitlyn, jinx, sivir, tristana, varus } from './batch01-marksmen'
import { janna, nami, seraphine, sona, soraka } from './batch01-support'

/**
 * Sources for every button, keyed by the ID and lower-case name below:
 * https://raw.communitydragon.org/16.24/plugins/rcp-be-lol-game-data/global/default/v1/champions/{id}.json
 * https://raw.communitydragon.org/16.24/game/data/characters/{name}/{name}.bin.json
 * The former identifies the damage type, trigger and number of hits.
 * Each rule names the latter's mScriptName and calculation or data values.
 */
export const batch01: Record<number, Kit> = {
  15: sivir, 16: soraka, 18: tristana, 32: amumu, 37: sona, 40: janna,
  45: veigar, 51: caitlyn, 53: blitzcrank, 54: malphite, 61: orianna,
  89: leona, 101: xerath, 110: varus, 111: nautilus, 147: seraphine,
  222: jinx, 236: lucian, 267: nami, 518: neeko,
}
