"""Convert the project's editable GeoJSON into the three offline rendering assets."""
import argparse
import json
import math
import sys
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
from border_ranks import rank

DATA = Path(__file__).resolve().parent
DEFAULT_MAP = DATA.parent / "assets" / "maps" / "茅台星.geojson"


def spherical_ring(closed):
    if len(closed) < 4 or closed[0] != closed[-1]:
        raise ValueError("Each GeoJSON ring needs at least three vertices and a closing point")
    ring = []
    for point in closed[:-1]:
        lon, lat = point[:2]
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError(f"Coordinates outside longitude/latitude range: {point}")
        ring.append([lon, lat])
    # In GeoJSON a whole polar cap has artificial chart edges. On the sphere
    # its boundary consists only of its coastline across the antimeridian.
    if any(abs(p[1]) == 90 for p in ring) and {p[0] for p in ring} >= {-180, 180}:
        def frame_edge(p, q):
            return (abs(p[0]) == 180 and p[0] == q[0]) or (abs(p[1]) == 90 and p[1] == q[1])

        edges = [frame_edge(p, ring[(i+1) % len(ring)]) for i, p in enumerate(ring)]
        starts = [i for i in range(len(ring)) if edges[i-1] and not edges[i]]
        if len(starts) == 1:
            coast = []
            i = starts[0]
            while not edges[i]:
                coast.append(ring[i])
                i = (i+1) % len(ring)
            if abs(coast[0][0] - ring[i][0]) == 360 and abs(coast[0][1] - ring[i][1]) < 1e-8:
                ring = coast
    if len(ring) < 3:
        raise ValueError("A spherical boundary needs at least three vertices")
    return ring


def sector(ring):
    """Default interactive group for maps without an authored region label."""
    x = y = z = 0
    for lon, lat in ring:
        lon, lat = map(math.radians, (lon, lat))
        x += math.cos(lat) * math.cos(lon)
        y += math.cos(lat) * math.sin(lon)
        z += math.sin(lat)
    lon = math.degrees(math.atan2(y, x))
    quadrant = min(3, int((lon + 180) / 90))
    return ("北域" if z >= 0 else "南域") + " · " + ("西外区", "西内区", "东内区", "东外区")[quadrant]


def mark_coasts(countries):
    def edges(country):
        for flat in country["r"]:
            points = [((x + 180) % 360 - 180, y) for x, y in zip(flat[::2], flat[1::2])]
            for a, b in zip(points, points[1:] + points[:1]):
                yield tuple(sorted((a, b)))

    uses = Counter(edge for country in countries for edge in set(edges(country)))
    for country in countries:
        country["coastal"] = any(uses[edge] == 1 for edge in edges(country))


def camera_views(collection):
    # Sample the GeoJSON in a 5-degree grid. Water distance chooses the
    # open-ocean view, and counts of different neighbours find populated coasts.
    width, height, step = 72, 36, 5
    grid = [[0] * width for _ in range(height)]
    for code, feature in enumerate(collection["features"], 1):
        geo = feature["geometry"]
        polygons = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
        for polygon in polygons:
            for j in range(height):
                lat = (j + .5) * step - 90
                crosses = []
                for ring in polygon:
                    for p, q in zip(ring, ring[1:]):
                        if (p[1] > lat) != (q[1] > lat):
                            crosses.append(p[0] + (q[0]-p[0])*(lat-p[1])/(q[1]-p[1]))
                crosses.sort()
                for left, right in zip(crosses[::2], crosses[1::2]):
                    start = max(0, math.ceil((left + 180)/step - .5))
                    stop = min(width, math.ceil((right + 180)/step - .5))
                    grid[j][start:stop] = [code] * (stop-start)

    def camera(cell, zoom):
        i, j = cell
        return [(i + .5) * step - 180, (j + .5) * step - 90, zoom]

    def neighborhood(cell):
        i, j = cell
        return [grid[y][x % width] for y in range(max(0, j-2), min(height, j+3))
                for x in range(i-2, i+3)]

    def direction(cell):
        lon, lat = map(math.radians, camera(cell, 1)[:2])
        return math.cos(lat)*math.cos(lon), math.cos(lat)*math.sin(lon), math.sin(lat)

    land = [(i, j) for j, row in enumerate(grid) for i, value in enumerate(row) if value]
    sea = [(i, j) for j, row in enumerate(grid) for i, value in enumerate(row) if not value]
    if not land or not sea:
        raise ValueError("A planet needs both land and ocean visible at a 5-degree map resolution")
    land_dirs = [direction(cell) for cell in land]

    def closest_land(cell):
        x, y, z = direction(cell)
        return max(x*a + y*b + z*c for a, b, c in land_dirs)

    ocean = min(sea, key=closest_land)
    crowd = max(land, key=lambda cell: len(set(neighborhood(cell)) - {0}))
    islands = max(land, key=lambda cell: len(set(neighborhood(cell))) * neighborhood(cell).count(0))
    close = next((p for p in land if grid[p[1]][p[0]] == 1), crowd)
    return dict(pacific=camera(ocean, 1), sea=camera(ocean, 10), islands=camera(islands, 3.8),
                crowd=camera(crowd, 2.2), close=camera(close, 14))


def xilan_coordinates(lon, lat):
    """Use the pole at native 10 E, 12 S; keep the opening meridian centered."""
    tilt = math.radians(78)
    meridian = math.radians((lon + 170) % 360)
    phi = math.radians(lat)
    x = math.cos(phi) * math.cos(meridian)
    y = math.cos(phi) * math.sin(meridian)
    z = math.sin(phi)
    east = math.degrees(math.atan2(y, x * math.cos(tilt) - z * math.sin(tilt)))
    north = math.degrees(math.atan2(x * math.sin(tilt) + z * math.cos(tilt),
                                    math.hypot(y, x * math.cos(tilt) - z * math.sin(tilt))))
    # A half-turn about the 100° equatorial diameter preserves handedness.
    return round((200 - east + 180) % 360 - 180, 7), round(-north, 7)


def convert(collection, orient_xilan=False):
    countries, holes, seen = [], {}, set()
    if collection.get("type") != "FeatureCollection" or not collection.get("features"):
        raise ValueError("Supply a non-empty GeoJSON FeatureCollection")
    if len(collection["features"]) > 255:
        raise ValueError("The region picking texture supports at most 255 features")
    for index, feature in enumerate(collection["features"]):
        props = feature.get("properties") or {}
        code = str(feature.get("id", props.get("code", "")))
        if not code or code in seen:
            raise ValueError(f"Feature {index} needs a unique id or properties.code")
        seen.add(code)
        geo = feature["geometry"]
        polygons = geo["coordinates"]
        if geo["type"] == "Polygon":
            polygons = [polygons]
        elif geo["type"] != "MultiPolygon":
            raise ValueError(f"{code} has unsupported geometry {geo['type']}")
        rings, outer, parents = [], [], {}
        for polygon in polygons:
            parent = len(rings)
            for i, closed in enumerate(polygon):
                ring = spherical_ring(closed)
                if i:
                    parents[len(rings)] = parent
                else:
                    outer.append(ring)
                rings.append([v for p in ring for v in p])
        if not outer:
            raise ValueError(f"{code} has no exterior ring")
        color = int(props.get("color", index % 18))
        if not 0 <= color < 18:
            raise ValueError(f"{code} needs a palette index from 0 to 17")
        countries.append(dict(n=code, cn=str(props.get("name") or code), c=color, r=rings,
                              region=str(props.get("region") or sector(max(outer, key=len)))))
        if parents:
            holes[code] = parents
    mark_coasts(countries)
    views = camera_views(collection)
    if orient_xilan:
        for country in countries:
            for ring in country["r"]:
                ring[:] = [value for lon,lat in zip(ring[::2],ring[1::2])
                          for value in xilan_coordinates(lon,lat)]
        for camera in views.values():
            camera[:2] = xilan_coordinates(*camera[:2])
    return {"name": str(collection.get("name", "")), "countries": countries,
            "views": views}, {"patches": {}, "holes": holes}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geojson", nargs="?", type=Path, default=DEFAULT_MAP)
    parser.add_argument("--output-dir", type=Path, default=DATA,
                        help="Directory for the three map files used by the planet viewer")
    args = parser.parse_args()
    dest = args.output_dir.resolve()
    world, topology = convert(json.loads(args.geojson.read_text(encoding="utf-8-sig")),
                              orient_xilan=args.geojson.resolve() == DEFAULT_MAP.resolve())
    levels = rank(world["countries"])
    dest.mkdir(parents=True, exist_ok=True)
    for filename, symbol, data in (("world.js", "WORLD_DATA", world),
                                   ("crystal-topology.js", "CRYSTAL_TOPOLOGY", topology),
                                   ("border-detail.js", "BORDER_DETAIL", levels)):
        value = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        (dest / filename).write_text(f"// Generated with data/build_map.py\nwindow.{symbol}={value};\n",
                                     encoding="utf-8", newline="\n")
    print(f"{len(world['countries'])} regions, {len(levels)} ranked boundary vertices -> {dest}")


if __name__ == "__main__":
    main()
