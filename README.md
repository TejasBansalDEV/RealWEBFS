# RealWEBFS

A flight simulator that runs in a web page. The whole Earth is in it, built from simple low-poly blocks and lit with real sun angles, haze and shadows.

- **Ten aircraft**: Cessna 172, Boeing 737, Airbus A320, Boeing 747, Airbus A380, Dash 8, Citation Jet, F-16, Spitfire, Concorde. Each has its own engines, gear, flaps, cockpit and handling.
- **The whole world**: every country, real coastlines, rivers, mountains and borders, cities sized by population, 28 landmarks, and airports with their real runways.
- **Short trips**: distances are shrunk 15 times, so Delhi to Mumbai takes about ten minutes. Airports, aircraft and buildings stay full size.
- **Rooms for friends**: pick a part of the world, send the invite code, and up to eight people see each other fly there.
- **Nothing to install, no keys, no server**: a 5 MB download, then it runs by itself.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the finished website to `dist/`. Any static host can serve that folder. On Netlify, choose **Add new project > Import an existing project** and pick this repository: `netlify.toml` holds the settings. To use GitHub Pages instead, set **Settings > Pages > Source** to *GitHub Actions* and run the *Publish website* workflow.

## Fly with friends

1. Press **Fly with friends**, then **Make a room**.
2. Choose an airport and how much of the world around it to open: city, region, country or everything.
3. Send the code (or the link) to your friends. They press **Fly with friends** and type it in.

Everyone gets a colour, a name tag and an arrow that points to them. The room's maker sets the weather and the time of day. **Fly beside** puts you next to a friend who is already in the air. Nobody can bump into anyone, and at the edge of the area you are turned around.

There is no game server. The code itself holds the area, and the browsers connect straight to each other with [Trystero](https://github.com/dmotz/trystero), which introduces them through public Nostr relays. Good to know:

- Players' devices can see each other's internet address, so share codes only with people you trust.
- A few strict networks (some offices and schools) block such connections. Another Wi-Fi or mobile data usually works.
- To use relays of your own, list them on the page: `<html data-relays="wss://one.example wss://two.example">`.
- Where the page is shown as a Claude artifact, it uses the live room Claude provides instead, and only people who can open that page can join.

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
| `src/net` | Rooms: invite codes, messages between players, smoothing, and the two ways to connect |
| `src/ui` | Hangar, globe, instruments, landing report |
| `src/main.ts` | Ties it together: screens, cameras, the frame loop |
| `tools` | The script that packs the world map |
| `dev` | Viewers for single aircraft and places, used while building |
| `test` | Whole flights, storms, mountain airports and hand-flown landings |

`npm test` runs 158 checks without a screen, among them every aircraft taken off and landed by hand by a simulated player in both modes.

## Credits

Coastlines, borders, rivers and cities: [Natural Earth](https://www.naturalearthdata.com/) (public domain), using its India edition for borders. Airports and runways: [OurAirports](https://ourairports.com/data/) (public domain). Ground colours: NASA Blue Marble. Heights: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen on AWS, drawn from SRTM, GMTED2010, ETOPO1 and [other sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Lettering: B612, SIL Open Font Licence. 3D engine: three.js, MIT licence. Connections between players: Trystero, MIT licence.

Liveries are invented. This project is not connected to any airline or manufacturer.
