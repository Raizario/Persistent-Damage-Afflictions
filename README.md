# Persistent Damage & Afflictions

**Version 0.2.0 — Experimental build**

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

As GM, right-click a token and open **Afflictions** to access the separate persistent-affliction panel. Toggle conditions on/off, increase or decrease their dice with +/−, manually roll persistent damage, or clear tracked Corrosion scars. Afflictions are stored as Active Effects with individual status identifiers and icons.

If the HUD button is unavailable, select a token and use this script macro:

```js
await game.persistentAfflictions.showActor(canvas.tokens.controlled[0].actor);
```

## Combat and damage resolution

At the beginning of a creature's turn, the module rolls each active affliction, largest die first. Ties are shuffled randomly. It creates real D&D 5e DamageRoll chat messages, intended to support Dice So Nice.

The active GM can resolve each card using Apply ×1, ¼, ½, ×2, ×4, or ×0. Damage is directed to the afflicted actor through the system's native damage application pipeline rather than direct HP subtraction. This is intended to respect resistance, immunity, vulnerability, damage reduction, and temporary HP. The die steps down after successful application, not when the roll appears.

Dismiss an unwanted or outdated roll without stepping down the die. An unresolved roll blocks another outstanding roll for the same effect and die. Resolve or dismiss it before rolling again.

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

## Overflow and spell catalog

Burning and Laceration Overflow produce additional typed damage rolls. Other Overflow effects currently produce descriptions and counters for manual adjudication. Corrosion's cumulative AC scar counter is tracked but does not automatically modify AC.

Import the existing spell reference catalog as GM:

```js
await game.persistentAfflictions.importCatalog();
```

The catalog creates world compendium reference entries, not fully automated spells. Consult the original supplement for full rules.

## Known limitations and testing status

This version is published on main for installation and testing, not certified for production use.

- JavaScript syntax and randomized die-order tests passed during announcement development.
- Live Foundry installation, HUD rendering, status icon availability, activity fields, Dice So Nice, hit detection, native damage calculations and multiplayer behavior require verification.
- Non-damage Overflow penalties, automatic failed-save applications, and special spell interactions remain incomplete.
- Outside-combat processing is limited to the active GM's viewed scene.
- Robust multi-GM and combat-transition behavior still needs testing.

No Foundry core or D&D 5e system files are modified.

## Changelog

### 0.2.0
- Separate token HUD controls and affliction toggles.
- Typed damage rolls and native damage application with multipliers.
- Item defaults and activity overrides, recorded-hit handling and manual target application.
- Optional minimum starting die rule and unpaused outside-combat automation.
- Colored screen announcements, descending die priority, randomized ties and per-client visual preference.
- Main-branch manifest and download archive.

### 0.1.x
- Initial persistent-die tracking, GM panel, Overflow notifications and spell reference catalog.
