# RealWEBFS

A flight simulator that runs in a web page. The whole Earth is in it, built from simple low-poly blocks and lit with real sun angles, haze and shadows.

- **Ten aircraft**: Cessna 172, Boeing 737, Airbus A320, Boeing 747, Airbus A380, Dash 8, Citation Jet, F-16, Spitfire, Concorde. Each has its own engines, gear, flaps, cockpit and handling.
- **The whole world**: every country, real coastlines, rivers, mountains and borders, cities sized by population, 28 landmarks, and airports with their real runways.
- **Short trips**: distances are shrunk 15 times, so Delhi to Mumbai takes about ten minutes. Airports, aircraft and buildings stay full size.
- **Nothing to install, no keys, no server**: a 5 MB download, then it runs by itself.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the finished website to `dist/`. Any static host can serve that folder. To use GitHub Pages, set **Settings > Pages > Source** to *GitHub Actions* and run the *Publish website* workflow.

## Fly it

| Keys | What they do |
| --- | --- |
| Arrow keys | Yoke: down lifts the nose, left and right bank |
| `W` `S` | More and less power |
| `A` `D` | Rudder, and steering on the ground |
| `G` | Landing gear |
| `F` `V` | Flaps down and up one step |
| `B` or space | Wheel brakes |
| `X` `R` | Air brakes, reverse thrust |
| `P` | Autopilot: flies the whole trip, landing included |
| `T` | Speed up time |
| `C` | Camera: chase, cockpit, window seat, fly-by |
| `M` | World map, where you can change destination |
| `L` `K` `U` | Landing gates, mouse yoke, sound |
| `H` `Esc` | Help, pause |

A gamepad works too, and on a touch screen the yoke, levers and buttons can be dragged.

**Easy** handling holds the flight path when you let go, stops you stalling and softens the last few metres. **Real** handling takes that help away: you can stall, scrape the tail or drop a wing. The trim slowly follows what you hold, so you can let go once the aircraft is settled.

## How it is put together

| Folder | Contents |
| --- | --- |
| `src/sim` | Flight physics (120 steps a second) and the autopilot |
| `src/planes` | Aircraft data, 3D models and cockpits, all generated in code |
| `src/world` | Map data, terrain, light and sky, airports, cities, landmarks, clouds |
| `src/game` | Input, sound (synthesised), effects, take-off and landing rules |
| `src/ui` | Hangar, globe, instruments, landing report |
| `src/main.ts` | Ties it together: screens, cameras, the frame loop |
| `tools` | The script that packs the world map |
| `dev` | Viewers for single aircraft and places, used while building |
| `test` | Whole flights, storms, mountain airports and hand-flown landings |

`npm test` runs 140 checks without a screen, among them every aircraft taken off and landed by hand by a simulated player in both modes.

## Credits

Coastlines, borders, rivers and cities: [Natural Earth](https://www.naturalearthdata.com/) (public domain), using its India edition for borders. Airports and runways: [OurAirports](https://ourairports.com/data/) (public domain). Ground colours: NASA Blue Marble. Heights: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen on AWS, drawn from SRTM, GMTED2010, ETOPO1 and [other sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Lettering: B612, SIL Open Font Licence. 3D engine: three.js, MIT licence.

Liveries are invented. This project is not connected to any airline or manufacturer.
