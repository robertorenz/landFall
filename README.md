# LANDFALL — Amphibious Assault

An original 3D, multi-stage amphibious-assault campaign for the browser, built with Three.js. It is inspired by the 1980s home-computer beach-assault games but is a new game, with its own stages, mechanics and look. There is no build step and there are no asset files. Every model is built procedurally from low-poly primitives, and every sound is synthesized with WebAudio.

## Play

**Play online:** https://robertorenz.github.io/landFall/

To run it locally, serve the folder with any static web server and open `index.html`:

```
python -m http.server 8000
# then open http://localhost:8000
```

ES modules need a server. Opening the file straight from disk (`file://`) won't work.

## The campaign: five stages, endless tours

| # | Stage | What you do |
|---|-------|-------------|
| 1 | **Strait Run** | Third-person fast attack craft. Run a 2 km fortified channel between the cliffs with drifting mines, patrol boats, cliff batteries and torpedo spreads. Floating supply crates patch the hull. |
| 2 | **Sky Shield** | First-person twin AA mount on a carrier. Four waves of fighters, dive bombers and torpedo planes. Watch barrel heat, use proximity-fuzed flak, follow the lead markers, and shoot torpedoes in the water. |
| 3 | **Broadside** | Long-range gunnery duel. Set bearing and range, and the ring on the sea shows where the salvo will land. Time of flight is long, so lead your targets. Enemy fire brackets you and gets more accurate with each salvo. |
| 4 | **Landfall** | Tank assault up the beach. Drive with WASD and aim the turret with the mouse. Destroy bunkers, AT guns and infantry, avoid buried mines using the beeping detector, collect repair crates and blow the fortress gate. |
| 5 | **Extraction** | Helicopter rescue. Destroy each camp's guard tower, land beside the compound, load up to 8 prisoners and fly them back to the carrier deck. AA flak and homing SAMs defend the island, and flares break a missile lock. |

Clear all five stages to start the next **Tour of Duty**. Each tour has more enemies, and they hit harder and fire faster. You get **3 lives** per campaign, and a failed stage costs one. Retrying a stage resets your score to what it was when that stage started.

## Controls

| Stage | Controls |
|---|---|
| Strait Run | W/S throttle · A/D steer · mouse traverses the bow gun · Space/Click fire |
| Sky Shield | Mouse or arrows aim · Click/Space cannons · Right click/F flak |
| Broadside | Mouse X or A/D bearing · Mouse Y, W/S or wheel range · Click/Space fire · Right click/F zoom |
| Landfall | W/S drive · A/D turn · mouse aims turret · Click/Space main gun · Right click/F machine gun |
| Extraction | W/S move · A/D turn · E/Q climb/descend · Click rockets · Right click/F chin gun · X flares |

Esc or P pauses, and M toggles sound. Difficulty can be Recruit, Regular or Veteran.

## Features

- Real-time 3D with Three.js r160: shadow-mapped sun, gradient sky dome with sun glow, ACES tone mapping and fog
- An animated low-poly ocean whose wave field is shared by every floating object, so boats, mines and torpedoes ride the same waves you see
- Analytic heightfield terrain for the channel cliffs, the beach and bluff, and the island, used for both rendering and physics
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
js/stages.js        the five stages and the attract-mode scene
js/main.js          state machine, campaign flow, HUD, radar, modals
vendor/             three.module.min.js (MIT, see THREE-LICENSE)
```
