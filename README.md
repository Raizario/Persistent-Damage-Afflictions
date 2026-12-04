# Persistent Damage & Afflictions

**Version 0.3.3 — Experimental build**

A standalone Foundry VTT module for escalating and decaying persistent damage in D&D 5e. No Midi-QOL dependency. Developed for Foundry V14 and targeting D&D 5e 6.2.x (live compatibility testing pending).

## Installation and updates

In Foundry Setup, open **Add-on Modules → Install Module**, paste this manifest URL, and click Install:

```text
https://raw.githubusercontent.com/Raizario/Persistent-Damage-Afflictions/main/module.json
```

[Manifest](https://raw.githubusercontent.com/Raizario/Persistent-Damage-Afflictions/main/module.json) | [Download ZIP](https://github.com/Raizario/Persistent-Damage-Afflictions/archive/refs/heads/main.zip)

Enable Persistent Damage & Afflictions under Manage Modules in your world. Use the same manifest URL for future versions, or use Foundry's module update controls. The manifest currently downloads the main-branch archive.

Back up your world before testing this experimental version.

## Afflictions

| Affliction | Damage type | Announcement color |
| --- | --- | --- |
| Laceration | Slashing | Blood red |
| Burning | Fire | Orange |
| Poison | Poison | Toxic green |
| Rot | Necrotic | Brown |
| Corrosion | Acid | Yellow-green |
| Frostbite | Cold | Ice blue |
| Psychic Strain | Psychic | Purple |
| Shock | Lightning | Yellow |

### Persistent dice

The progression is **d4 → d6 → d8 → d10 → d12**.

- Each creature can have one active die per affliction, with multiple different afflictions active simultaneously.
- A new affliction begins at the source's starting die.
- Reapplication normally increases the current die by one step. Reapplication at d12 triggers Overflow.
- With **Minimum starting die on reapplication** enabled, an incoming die larger than the current die replaces it. Equal or smaller incoming dice still escalate normally, including Overflow at d12.
- After resolving persistent damage, the die steps down once. Resolving d4 removes the affliction.

Example: Burning d6 + incoming Burning d12 becomes d8 normally, or d12 with the optional minimum rule. Burning d8 + incoming Burning d4 becomes d10 in either mode.

## Token controls

As GM, right-click a token and open **Afflictions** to access the separate persistent-affliction panel. Select Off or an exact die (d4–d12) for each condition, manually roll persistent damage, or clear tracked Corrosion scars. Use − or + to decrease or increase by one die size; + at d12 triggers Overflow. Direct selection and ordinary manual steps do not emit module-specific die-change chat messages. Afflictions are stored as Active Effects with individual status identifiers and icons.

If the HUD button is unavailable, select a token and use this script macro:

```js
await game.persistentAfflictions.showActor(canvas.tokens.controlled[0].actor);
```

## Combat and damage resolution

At the beginning of a creature's turn, the module rolls each active affliction, largest die first. Ties are shuffled randomly. It creates real D&D 5e DamageRoll chat messages, intended to support Dice So Nice.

The active GM resolves each card using the native D&D 5e damage application tray and its multipliers. Damage is directed to the afflicted actor through the system's native damage application pipeline rather than direct HP subtraction. This is intended to respect resistance, immunity, vulnerability, damage reduction, and temporary HP. The die steps down after successful application, not when the roll appears.

Dismiss a roll without stepping down the die. Unresolved rolls no longer block subsequent turns. Older rolls can still apply damage, but will not step down an affliction that has changed since the roll. Reverse Affliction Resolution restores the previous die if it has not changed subsequently; it does not undo HP damage. Explicit chat feedback reports changes or unchanged severity. Combat turn processing waits 750 ms after turn/round or pending initiative changes and tracks combatant IDs once per round; compatibility with slow initiative rerolls needs live testing.

## Screen announcements

During combat turn-start damage rolls, colored text such as **Burning Occurs!** appears at a randomized screen position. Announcements follow the same descending die order as the damage rolls, with randomized ties. They are queued individually, last approximately 1.15 seconds, and have a 0.15-second gap. Text floats and fades without intercepting clicks; reduced-motion preferences use a fade instead.

Announcements are intended for connected users who can see the corresponding live roll. They do not create additional chat messages. Each user can disable them independently. Manual ticks and outside-combat ticks do not currently display these announcements.

## Weapons, spells and activities

The module adds persistent-affliction configuration to item Details and supported activity sheets, with a legacy **Persistent Affliction Settings** button also available where supported.

Choose an affliction, starting die, and application mode, then save the configuration.

- **Apply on hit:** Intended to use D&D 5e's recorded attack target results to apply the affliction to successful hits.
- **Manual / save result:** GM-confirmed application for recorded targets; useful for saving-throw spells.
- **Disabled:** No affliction application.
- **Inherit item default:** Available on activities, allowing individual activities to override or disable the item's default.

Automatic failed-save resolution and special spell interactions are not yet implemented. Verify field placement, hit detection, and target handling in your Foundry installation.

## Module settings

Open **Game Settings → Configure Settings → Persistent Damage & Afflictions**.

| Setting | Default | Scope |
| --- | --- | --- |
| Resolve persistent damage at combat turn start | On | World |
| Automatically apply combat persistent damage | Off | World |
| Minimum starting die on reapplication | Off | World |
| Automatic persistent damage outside combat | Off | World |
| Show persistent affliction screen announcements | On | Client |

Outside-combat automation processes afflictions every six unpaused real-time seconds on the active GM's viewed scene. Actors participating in active combat are excluded, and damage is applied automatically.

Existing worlds retain previously saved settings, including automatic damage. Check these settings before testing.

## Spell compendium

The module ships the complete 58-spell catalog from the Persistent Damage & Afflictions supplement (pages 4–17). On first world load, the active GM automatically creates a normal world Item compendium named **Persistent Afflictions — Spells** using Foundry's native compendium API. This approach avoids shipping an unverified binary LevelDB database. The catalog source and native spell-item factory are bundled with the module.

Open **Compendium Packs → Persistent Afflictions — Spells**. Drag individual spells directly onto an actor's sheet or into the Items directory. To import all spells as world Items, use the compendium's Import All Content command. The importer attempts to create folders for each spell level. It adds missing entries without creating duplicates and upgrades the old reference placeholders without overwriting already-authored or unrelated same-name items.

If the pack does not appear, run this GM script macro:

```js
await game.persistentAfflictions.importCatalog();
```

| Spell level | Count |
| --- | ---: |
| Cantrips | 14 |
| 1st | 9 |
| 2nd | 17 |
| 3rd | 7 |
| 4th | 4 |
| 5th | 4 |
| 6th | 1 |
| 8th | 1 |
| 9th | 1 |
| **Total** | **58** |

Every item has its level, school, class eligibility in its description, casting time, range, components, duration, concentration, rules description, higher-level text, and a thematic icon referenced from the supplied D&D 5e spell sources. These are complete usable spell entries, with source rules expressed concisely rather than reproduced verbatim. Alternate spells retain their Alt. suffix and do not replace standard system spells.

The factory generates 76 native activities (14 attack, 31 save, 2 damage, 29 utility). Chromatic Infliction and Esoteric Infliction offer individual activity choices for each damage type. Ongoing spell triggers, including Witch Bolt's pulse and Flaming Sphere's ram, use separate activities configured not to consume another spell slot. Straightforward attacks have affliction flags and save-based spells expose GM-confirmed application buttons, including separate outcomes when the spell applies an affliction even on a successful save. Persistent die scaling is configured for standard cantrip tiers and higher-level casts. Ordinary damage scaling is configured where it maps directly to the system's scaling fields.

Special spell interactions such as transferring, converting, locking, purging and detonating afflictions, conditional damage, recurring area triggers, spell-specific duration or target scaling, and complex upcasting of repeat activities are not fully automated. Resolve these using the actual spell description and GM controls. In particular, follow-up activities may need the original slot level applied manually. Class eligibility is listed on each spell; native class spell-list registration is not included. All in-game activity behavior still requires testing.

## Overflow

Burning and Laceration Overflow produce additional typed damage rolls. Other Overflow effects currently produce descriptions and counters for manual adjudication. Corrosion's cumulative AC scar counter is tracked but does not automatically modify AC.

## Known limitations and testing status

This version is published on main for installation and testing, not certified for production use.

- JavaScript syntax and randomized die-order tests passed during announcement development.
- Live Foundry installation, HUD rendering, status icon availability, activity fields, Dice So Nice, hit detection, native damage calculations and multiplayer behavior require verification.
- Non-damage Overflow penalties, fully automatic failed-save applications, special spell interactions and some complex spell scaling remain incomplete.
- Outside-combat processing is limited to the active GM's viewed scene.
- Robust multi-GM and combat-transition behavior still needs testing.

No Foundry core or D&D 5e system files are modified.

## Changelog

### 0.3.3
- Restore compact minus and plus buttons alongside the exact-die dropdown. Plus at d12 triggers Overflow; ordinary manual steps remain quiet.

### 0.3.2
- Explicit character-level cantrip tiers (5, 11, 17).
- Exact-die manual dropdowns; no manual escalation chat spam.
- Attempt native damage card creation with a compatible roll-card fallback if rejected; additional combat turn hook and per-affliction error handling.
- Live testing needed to confirm combat rolling and native card compatibility.

### 0.3.1
- Fix item Details/activity field placement and token panel click handling, five-column controls and live refresh.
- Use native damage cards, guarded application, optional reversal of affliction resolution, and allow unresolved rolls across turns.
- Add explicit die-change feedback and initiative stabilization with per-combatant per-round deduplication.
- Live testing still required; outside-combat automation was confirmed working by the user in v0.3.0.

### 0.3.0
- Complete 58-spell catalog with rules, source pages, thematic native icon paths, and 76 activities.
- Automatic creation of a normal draggable world Item compendium, with duplicate-safe migration from the old reference catalog.
- Multiple-choice elemental/esoteric activities, separate recurring spell activities, basic damage and persistent-die scaling, and GM-confirmed save application.

### 0.2.0
- Separate token HUD controls and affliction toggles.
- Typed damage rolls and native damage application with multipliers.
- Item defaults and activity overrides, recorded-hit handling and manual target application.
- Optional minimum starting die rule and unpaused outside-combat automation.
- Colored screen announcements, descending die priority, randomized ties and per-client visual preference.
- Main-branch manifest and download archive.

### 0.1.x
- Initial persistent-die tracking, GM panel, Overflow notifications and spell reference catalog.

## Source attribution

Original homebrew content © 2026 Raizario, as stated in the supplied supplement. The supplement includes material from Wizards of the Coast LLC's System Reference Document 5.1, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This module references existing Foundry icon assets rather than redistributing them.
