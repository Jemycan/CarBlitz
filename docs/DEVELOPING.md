# Developing CarBlitz

How the code is laid out, how to add to the game, and how it is built and hosted. For what the game is,
see the [README](../README.md).

## Commands

| Command          | What it does                                                           |
| ---------------- | ---------------------------------------------------------------------- |
| `npm install`    | Fetch the tools, once                                                  |
| `npm run dev`    | Play at http://localhost:5178, rebuilt every time the page is reloaded |
| `npm run build`  | Write the finished game to `dist/index.html`, a single file            |
| `npm run format` | Tidy the code style                                                    |

## Where things are

| Folder          | What it holds                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------- |
| `src/main.js`   | Start-up: builds everything in order, then starts the loop                                         |
| `src/config/`   | Numbers and lists to change first: cars, roads, events, upgrades, fuel, controls, graphics presets |
| `src/core/`     | Small shared helpers: maths, page elements, saved progress                                         |
| `src/world/`    | The island as data: terrain, biomes, roads, junctions, ramps, fuel stations                        |
| `src/render/`   | Drawing: terrain, roads, plants, sky, lights, film finish, what is in view                         |
| `src/scenery/`  | The city, signs, fuel stations and roadside objects                                                |
| `src/vehicles/` | Car physics, bodywork, damage and upgrades                                                         |
| `src/ai/`       | Racing line and rival drivers                                                                      |
| `src/traffic/`  | Traffic and people                                                                                 |
| `src/game/`     | Rules: loop, input, camera, races, fuel, skills, menus' actions, frame rate                        |
| `src/ui/`       | On-screen display, speedometer, gauges, maps, race setup, garage, controls screen                  |
| `src/audio/`    | Engine, world sounds and menu music                                                                |
| `src/replay/`   | Replay clips                                                                                       |
| `src/dev/`      | Console tools, switched on only by `npm run dev`                                                   |

`config` and `world` never depend on `ui`. The world is computed first and drawn second, so roads and
physics always agree.

## Common changes

- **Add a car:** copy an entry in `src/config/cars.js`. It appears in the garage, and rivals can use it.
  `top` is in metres per second; the speedometer scales itself to it.
- **Add a road or track:** add an entry in `src/config/roads.js`. Terrain, junctions, markings, the
  map and traffic follow from it.
- **Add a race:** add an entry in `src/config/events.js` naming that road.
- **Change what search engines and shared links show:** the top of `src/index.html`, the about page and pictures in
  `src/site/`, and the site's address, `SITE`, in `build.mjs`.
- **Set the feedback form:** paste its address into `src/config/links.js`, and the button appears in the menu.
- **Change how fast players earn:** `src/config/rewards.js` holds every payout.
- **Change how a type of car drives:** `src/config/handling.js` describes each type (muscle, rally,
  truck and so on) in a row of numbers, including how it copes with rain. `src/vehicles/physics.js` reads them.
- **Add or change a kind of weather:** `src/config/weather.js`. The menus are built from that list.
- **Change the street lamps outside the city:** `src/scenery/road-lamps.js`.
- **Change how quickly the keys turn the wheel:** `src/game/steering.js`.
- **Change what the map says about a place:** `src/ui/map-details.js`.
- **Change the look of sand and dirt:** the textures themselves are in `src/render/textures.js`, what lies on
  the desert floor in `src/render/terrain.js`, and the ruts, tyre prints and stones of a dirt track in
  `src/render/road-mesh.js`. Stones and scrub beside the tracks are placed in `src/render/scatter.js`.
- **Change the road names on the map:** `src/ui/map-names.js`. Each has one fixed place, and zooming only
  fades it in.
- **Change what car paint mirrors:** `src/render/surroundings.js` draws the picture, `around` in
  `src/config/quality.js` sets its size, and `surroundings()` in `src/vehicles/materials.js` uses it.
- **Change the fog:** `mist` in `src/config/weather.js` for how much, `inMist()` in `src/render/post.js` for
  how it looks.
- **Add work that need not be done every frame:** give it a turn in `TURN` in `src/render/post.js`.
- **Move or remove a traffic car:** only through `retire()` in `src/traffic/cars.js`, which waits until the
  player cannot see it.
- **Tune or add a race difficulty:** `src/config/difficulty.js`. The weather, times and laps offered
  before a race are in `src/config/race-options.js`.
- **Change the mix, or add a volume slider:** `CHANNELS` at the top of `src/audio/sound.js`.
- **Change the colours or lettering:** the variables at the top of `src/index.html`, and
  `src/ui/theme.js` for everything drawn on a canvas.
- **Change how the race route looks:** `src/ui/driving-line.js` (the line on the track). Races are split
  into unmarked stages that pay a little each, in `src/game/checkpoints.js`.
- **Fires and explosions:** the numbers at the top of `src/game/wreck.js`. `IGNITES` in
  `src/traffic/cars.js` sets how hard a traffic car must be hit to burn.
- **Change the skyline:** `src/scenery/city-landmarks.js` picks and places stepped towers, roofs, roof
  gardens, skybridges and the cathedral. Their shapes are in `src/scenery/landmark-parts.js`.
- **Add a fuel station or change prices:** `src/config/fuel.js`.
- **Add a stunt jump:** add a line to `STUNT_JUMPS` in `src/config/stunt-jumps.js`. `src/world/ramps.js`
  finds a safe spot near there and levels the way in. `src/game/stunt-jumps.js` measures and pays.
- **Change the map or navigation:** `src/ui/world-map.js` is the full-screen map, `src/ui/map.js` the small
  one. `src/world/route-finder.js` finds the way and `src/game/navigation.js` follows it.
- **Change the menu music:** chords, patterns and sections are at the top of `src/audio/music.js`.
- **Add a camera view:** add an entry in `src/config/cameras.js`. The C key and the settings list pick it up.
- **Change how a car's engine sounds:** `src/config/engines.js` gives each car its cylinders, firing
  order, idle and redline. `src/audio/engine.js` builds the sound from them.
- **Change how a surface sounds:** `GROUNDS` in `src/audio/tyres.js` has one recipe per surface.
- **Change the day lengths on offer:** `DAY_LENGTHS` in `src/game/settings.js`.
- **Change what a key does:** `src/game/input.js`, and describe it in `src/config/controls.js`, which
  the in-game controls screen is built from.
- **Traffic behaviour:** `src/traffic/cars.js` drives, `src/traffic/road-sense.js` is what drivers
  notice (bends, people, cars cutting across, room to pass).
- **Drifting:** the `DRIFT` table at the top of `src/vehicles/physics.js`.
- **Speed streaks:** `src/game/speed-blur.js`. They fade out whenever the view turns.
- **Graphics presets:** `src/config/quality.js`. `src/game/frame-governor.js` lowers resolution when
  frames run late and raises it again when there is room.

## Testing

Under `npm run dev` the browser console has `BLITZ`:

    BLITZ.drive('pass', 0.5, 18)        go halfway along a road at 18:00
    BLITZ.startRace(0)                  start the first event
    BLITZ.weather('rain')
    await BLITZ.benchmark.places(0.7)   milliseconds per frame in typical scenes
    await BLITZ.benchmark.compare({ grass: { hide: /^(grass|tuft)/ } })

## Hosting

Cloudflare Pages builds the game from this repository and serves it at https://carblitz.pages.dev. Every push to the main
branch updates the site. The settings are the build command `npm run build` and the output directory `dist`, which
holds the game, the trailer and a `_headers` file. Any other static host works the same way.

## Saved progress

`src/core/save.js` writes progress to the browser's localStorage under `carblitz`. It stays
there through updates, until the player clears the browser's site data. Progress saved under the game's
old name, `apex-island`, is picked up automatically.

Progress belongs to the site's address. Moving the game to another address starts everyone afresh.
