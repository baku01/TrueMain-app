# Reviewing a patch for the damage calculator

The calculator reads the game files of the patch it shows. A person checked its rules in one patch,
`patch` in `desktop/app/app/utils/damage/reviewed.json`. That file also holds a short hash, a fingerprint,
of everything the rules depend on, so the app knows what a later patch changed.

## What happens on a new patch

| Change | Result |
| ------ | ------ |
| New value in a champion file | Calculated with the new value |
| New structure in a champion calculation | Refused: the lines and combos that read it, or that take loose values from the same spell |
| New or missing value name in a spell without calculations (Aatrox R, Camille R, Darius E, Ezreal’s passive, Fiora E and R, Garen R, Kalista W, Karthus W, Master Yi R, Nocturne’s passive and W, Olaf W and R, Ryze R, Tristana Q, Trundle W, Tryndamere R, Twitch R, Vayne R, Viego E, Warwick W, Xayah W, Yone E, Zed W) | The lines that read that spell are refused |
| Any value or structure of an item, or a purchase limit of its groups | That item is refused by name |
| Text of a rune, or text or cooldown of a summoner spell | That rune or spell is refused by name |
| Duration that our code repeats (`pins.ts`) | Only the repeated button or the starting mark is refused |
| Value with no file to compare (`wiki.ts`) | Calculated, with a visible premise |
| New season | The calculator stays on the newest patch of the reviewed season |
| One source without the patch yet | The calculator uses the previous patch and says so |

The app compares when it loads the data. It does not need a new release to accept a value or to refuse a change.

**Not detected.** A behaviour that Riot changes without touching these files, such as the order of effects. Read the
patch notes for the champions, items and runes we cover before you accept anything.

**Refused without a real change.** Community Dragon sometimes learns the real name of a field that it showed as a code,
such as `{b3ef3984}`. The fingerprint changes, and a rule that looks for the code finds nothing. The report shows the
new name: correct the rule, then accept.

## Reading the report

`report.md` starts with what needs a decision and ends with what the app recalculates by itself. Each entry has the
champion and button, or the item, rune or spell, by name. It says what left and what entered a formula, each value
before and after, what the app does meanwhile, and links to both files. "Before" is the file of the reviewed patch, so
the first list and a fix published under the same patch number only have the new side.

An issue holds fewer characters than a large patch needs. When it is cut, it says how many entries are missing, at the
top and at the end. The whole report is in the artifact of the run.

## Accepting a change

1. Open the issue "Damage calculator: review patch …", or run **Damage patch** by hand with `newest`.
2. Read each difference in the game file and fix the rule and its tests if needed.
3. Run **Damage patch** by hand on your branch. In `accept`, name what you checked:
   `garen`, `garen/garene/totaldamage`, `item:3153`, `rune:8112`, `spell:14`, separated by commas, or `all`.
4. Download the artifact `damage-reviewed` and commit its `reviewed.json` over
   `desktop/app/app/utils/damage/reviewed.json`.

A moved duration in `pins.ts` cannot be accepted: correct the value there and where it is repeated.

Tick `rules` only when nothing is pending and you also checked the general rules (growth, resistances, critical
strikes, attack speed, penetration order) and the wiki list. It moves the reviewed patch, and with it the reviewed
season. Then update `patch` in `wiki.ts`, and the cut files and expected numbers in `desktop/app/tests`.

The `check` job compares the committed file with the patch it names. It therefore fails between accepting a
later patch and ticking `rules`, so do both in one review.

## When a combo needs more information

LeBlanc’s R copies the last basic ability in the combo. If she opens with R, choose Q, W or E for it to copy.
For each Taliyah Q after the first, specify on that step whether she casts from Worked Ground. When W pushes
the target over E, enter how many stones detonate (0–4) on the step that triggers the detonation.

## Left out of the calculation

Lissandra’s passive (it needs a champion’s death), LeBlanc’s Mirror Image (no damage), the healing of Swain’s R, the
area damage of Galio’s Colossal Smash and the flight of his R after the channel.

## Adding a champion

The script only walks the champions already in `reviewed.json`. Whoever adds a kit also adds the champion there, with
an empty entry: `"<id>": {}` under `champions`. The first push fails `check`, and its artifact `damage-reviewed` holds
the filled file. Check the new values in its `report.md`, then commit that `reviewed.json`.

Without the empty entry the patch check passes, and only the test `cover every calculated champion` warns you.

## First run

`reviewed.json` starts empty, and an empty file refuses every champion. The first push fails `check` and one test, and
its artifact holds the filled file for the patch that the rules were written against. Commit that file.

## Tests

`default-combos.test.ts` checks that the champions in `desktop/app/tests/fixtures/damage-champions/` match the
calculator’s roster. It uses the screen’s opening Q, E, R combo and checks for a finite total or a listed refusal.

`desktop/app/tests/fixtures/damage-patch/` holds real 16.24 files cut down to the nodes the engine reads.
`patch-e2e.test.ts` runs 17 champions through the loader, the build and the engine, with the arithmetic in
`patch-cases.ts`. `patch-review.test.ts` changes one node at a time and checks what is refused, and `patch-loose.test.ts` does
the same for values read outside a calculation. `patch-report.test.ts` covers the report.
