import { setup } from './motor-fixtures'
import elise from '../fixtures/damage-champions/elise.json'
import gnar from '../fixtures/damage-champions/gnar.json'
import jayce from '../fixtures/damage-champions/jayce.json'
import nidalee from '../fixtures/damage-champions/nidalee.json'

const files = { 60: elise, 76: nidalee, 126: jayce, 150: gnar }

/** Real spell records on a fixed base. 100 AD including 20 bonus, 80 AP, 1000 health. */
export function example(id: keyof typeof files, form: string, level = 11) {
  const spells = Object.values<object>(files[id].bin).filter(entry => 'mScriptName' in entry)
  const made = setup(id, spells, { attackDamage: 20, abilityPower: 80 })
  made.stats.attackdamage = 80
  made.scenario.attacker.level = level
  made.scenario.attacker.conditions = { form }
  return made
}

export function real(id: keyof typeof files, form: string) {
  const made = example(id, form)
  made.data.champions[id] = files[id]
  return made
}
