# Building the world map

`build_world.py` turns public map data into `public/data/world.bin`. The game only needs the result, which is already in the repository, so run this only to change the map.

```bash
pip install numpy scipy pillow
python3 tools/build_world.py raw public/data/world.bin
```

Put these files in a folder named `raw` first (git ignores it):

| File | Source |
| --- | --- |
| `ne_10m_land`, `ne_10m_lakes`, `ne_10m_admin_0_countries_ind`, `ne_50m_rivers_lake_centerlines`, `ne_10m_airports`, `ne_10m_populated_places_simple` (all `.geojson`) | `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/` |
| `airports.csv`, `runways.csv` | `https://davidmegginson.github.io/ourairports-data/` |
| `bm01.jpg` (January) and `bm07.jpg` (July) | Blue Marble Next Generation, 5400 x 2700, from `https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-base/` |
| `t5/{x}_{y}.png` for x and y from 0 to 31 | `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/5/{x}/{y}.png` |

Borders follow Natural Earth's India edition. To use another country's view, load a different `ne_10m_admin_0_countries_*` file in the script.

## Sharing the game as a page of text files

`npm run share` writes `dist-share/`. It is the same game with the map stored as JSON, for hosts that do not serve binary files to visitors.
