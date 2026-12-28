import type { Kit } from './rule'
import { karthus, ryze, syndra, velkoz, vex, zoe } from './batch02-mages'
import { corki, kennen, twistedfate, viktor } from './batch02-hybrids'
import { karma, lulu, milio, rakan, renata, thresh } from './batch02-support'
import { alistar, braum, maokai, sejuani } from './batch02-tanks'

/**
 * Sources for every button, keyed by the ID and lower-case name below:
 * https://raw.communitydragon.org/16.24/plugins/rcp-be-lol-game-data/global/default/v1/champions/{id}.json
 * https://raw.communitydragon.org/16.24/game/data/characters/{name}/{name}.bin.json
 * The former identifies the damage type, trigger and number of hits.
 * Each rule names the latter's mScriptName and calculation or data values.
 */
export const batch02: Record<number, Kit> = {
  4: twistedfate, 12: alistar, 13: ryze, 30: karthus, 42: corki,
  43: karma, 57: maokai, 85: kennen, 112: viktor, 113: sejuani,
  117: lulu, 134: syndra, 142: zoe, 161: velkoz, 201: braum,
  412: thresh, 497: rakan, 711: vex, 888: renata, 902: milio,
}
