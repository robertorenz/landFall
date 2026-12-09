# LANDFALL — Amphibious Assault

An original 3D, multi-stage amphibious-assault campaign for the browser, built with Three.js. It is inspired by the 1980s home-computer beach-assault games but is a new game, with its own stages, mechanics and look. There is no build step and there are no asset files. Every model is built procedurally from low-poly primitives, and every sound is synthesized with WebAudio.

![LANDFALL title screen](docs/screenshots/00-title.jpg)

## Play

**Play online:** https://robertorenz.github.io/landFall/

To run it locally, serve the folder with any static web server and open `index.html`:

```
python -m http.server 8000
# then open http://localhost:8000
```

ES modules need a server. Opening the file straight from disk (`file://`) won't work.

## The campaign: ten stages, endless tours

| # | Stage | What you do |
|---|-------|-------------|
| 1 | **Strait Run** | Third-person fast attack craft. Run a 2 km fortified channel between the cliffs with drifting mines, patrol boats, cliff batteries, and torpedo tubes in the coves that fire salvos across the channel at where you will be. Watch the wakes, then speed up, slow down or turn to slip through, or shoot the tube to silence it. Floating supply crates patch the hull. |
| 2 | **Sky Shield** | First-person twin AA mount on a carrier. Four waves of fighters, dive bombers and torpedo planes. The early waves attack from one side, named in the wave banner, and the final strike comes from every quarter. Watch barrel heat, use proximity-fuzed flak, follow the lead markers, and shoot torpedoes in the water. |
| 3 | **Deep Water** | Destroyer against a submarine pack. Sonar pings mark each contact and its depth. Right click fires a homing torpedo that locks on the contact nearest your aim and runs it down. Or set the depth charges to match, then roll them off the stern or throw them to the sides with the K-guns. Dodge the torpedo spreads, and use the deck gun on a raised periscope. |
| 4 | **Broadside** | Long-range gunnery duel. Set bearing and range, and the ring on the sea shows where the salvo will land. Time of flight is long, so lead your targets. Enemy fire brackets you and gets more accurate with each salvo. |
| 5 | **Landfall** | Tank assault up the beach. Drive with WASD and aim the turret with the mouse. Destroy bunkers, AT guns and infantry, avoid buried mines using the beeping detector, collect repair crates and blow the fortress gate. |
| 6 | **Covering Fire** | First-person heavy machine gun on a ridge. Your squad bounds from cover to cover across an open field to set charges on the compound wall. Near misses suppress the riflemen, rifle grenades knock out the MG nests, and smoke blocks their line of fire. Order the squad to hold or advance. |
| 7 | **Gauntlet** | Night prison break. Guide the prisoners one at a time across the yard past sweeping searchlights, a patrol car, an electric gate on a timer and a tower gun. Crouching lets bullets pass over. A sniper rifle takes out guards or shoots out a searchlight for a while. |
| 8 | **Extraction** | Helicopter rescue. Destroy each camp's guard tower, land beside the compound, load up to 8 prisoners and fly them back to the carrier deck. AA flak and homing SAMs defend the island, and flares break a missile lock. |
| 9 | **Canyon Run** | Gunship pursuit down a 3 km twisting canyon. Stop the commander's armoured train before it reaches the tunnel. Its flak wagons and the rim guns fire back, and steel cables are strung across the canyon. |
| 10 | **Ravine Duel** | The final confrontation. You and the commander face each other across a gorge on cliffs of three ledges each, throwing knives. Pick a target ledge, wind up and release. Duck under incoming knives or climb out of the way. Knives that meet in the air knock each other away. |

Clear all ten stages to start the next **Tour of Duty**. Each tour has more enemies, and they hit harder and fire faster. You get **3 lives** per campaign, and a failed stage costs one. Retrying a stage resets your score to what it was when that stage started.

## Screenshots

| | |
|---|---|
| **1 · Strait Run** | **2 · Sky Shield** |
| ![1 · Strait Run](docs/screenshots/01-strait-run.jpg) | ![2 · Sky Shield](docs/screenshots/02-sky-shield.jpg) |
| **3 · Deep Water** | **4 · Broadside** |
| ![3 · Deep Water](docs/screenshots/03-deep-water.jpg) | ![4 · Broadside](docs/screenshots/04-broadside.jpg) |
| **5 · Landfall** | **6 · Covering Fire** |
| ![5 · Landfall](docs/screenshots/05-landfall.jpg) | ![6 · Covering Fire](docs/screenshots/06-covering-fire.jpg) |
| **7 · Gauntlet** | **8 · Extraction** |
| ![7 · Gauntlet](docs/screenshots/07-gauntlet.jpg) | ![8 · Extraction](docs/screenshots/08-extraction.jpg) |
| **9 · Canyon Run** | **10 · Ravine Duel** |
| ![9 · Canyon Run](docs/screenshots/09-canyon-run.jpg) | ![10 · Ravine Duel](docs/screenshots/10-ravine-duel.jpg) |

## Controls

| Stage | Controls |
|---|---|
| Strait Run | W/S throttle · A/D steer · mouse traverses the bow gun · Space/Click fire |
| Sky Shield | Mouse or arrows aim · Click/Space cannons · Right click/F flak |
| Deep Water | W/S engine telegraph · A/D rudder · Q/E charge depth · Right click/T homing torpedo · Space stern charges · F K-guns · Click deck gun |
| Broadside | Mouse X or A/D bearing · Mouse Y, W/S or wheel range · Click/Space fire · Right click/F zoom |
| Landfall | W/S drive · A/D turn · mouse aims turret · Click/Space main gun · Right click/F machine gun |
| Covering Fire | Mouse aim · Click/Space machine gun · Right click/F rifle grenade · Q smoke · E hold/advance · Shift/wheel zoom |
| Gauntlet | D/→ run · A/← back up · S/↓/C get down · Click sniper rifle · R reload |
| Extraction | W/S move · A/D turn · E/Q climb/descend · Click rockets · Right click/F chin gun · X flares |
| Canyon Run | W/S climb/descend · A/D slide · Shift boost · C brake · Click chain gun · Right click/F rockets |
| Ravine Duel | W/S climb/drop a ledge · Mouse or Q/E target ledge · hold and release Click/Space to throw · Right click/Shift/C duck |

Esc or P pauses, and M toggles sound. Difficulty can be Recruit, Regular or Veteran.

**Mouse lock.** During play the game captures the mouse so the pointer can't drift onto another monitor. Esc releases it and pauses. Resume or click the view to capture it again. The **MOUSE LOCK** button in the corner turns this off.

### Testing stages

Add these to the URL to try any stage without clearing the ones before it. Your saved progress isn't changed.

| URL | Effect |
|---|---|
| `index.html?test` | Every stage is open in **Select Stage** |
| `index.html?stage=7` | Goes straight to stage 7's briefing |
| Shift+N (test mode) | Clears the current stage at once |

## Features

- Real-time 3D with Three.js r160: shadow-mapped sun, gradient sky dome with sun glow, ACES tone mapping and fog
- An animated low-poly ocean whose wave field is shared by every floating object, so boats, mines and torpedoes ride the same waves you see
- Analytic heightfield terrain for the channel cliffs, the beach and bluff, the island, the field, the prison yard, the canyon and the gorge, used for both rendering and physics
- Night lighting with sweeping searchlights, an instanced railway, and a knife duel with arcing, spinning throws that can collide in mid-air
- A pooled sprite particle system for explosions, smoke, water columns, wakes, sparks, burning wrecks and flares, plus debris and dynamic flash lighting
- A HUD with a radar sweep, world-space target brackets, lead indicators, floating score popups, warnings, banners and a damage vignette
- Modal dialogs for briefings, pause, stage clear, game over and confirmations. The game never uses a browser alert.
- High score, unlocked stages, difficulty and sound settings saved in `localStorage`

## Project layout

```
index.html          shell, HUD, title screen, modal
css/style.css       interface (naval night / sand / signal-orange palette)
js/core.js          math helpers, input, WebAudio synth
js/world.js         renderer, sky, ocean, FX, projectiles, procedural models, terrain
js/stages.js        base stage class, stages 1, 2, 4, 5, 8 and the attract-mode scene
js/stages2.js       stages 3, 6, 7, 9, 10 and the ten-stage running order
js/main.js          state machine, campaign flow, HUD, radar, modals
docs/screenshots/   README screenshots of the title screen and every stage
vendor/             three.module.min.js (MIT, see THREE-LICENSE)
```
