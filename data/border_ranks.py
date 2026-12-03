"""Rank removable vertices on coastlines and shared land borders."""
import heapq
import math
from collections import defaultdict

MAX_ERROR = 55  # hundredths of a degree in the local east/north plane


def edge(a, b):
    return (a, b) if a < b else (b, a)


def cells(a, b):
    for x in range(min(a[0], b[0]) // 100, max(a[0], b[0]) // 100 + 1):
        for y in range(min(a[1], b[1]) // 100, max(a[1], b[1]) // 100 + 1):
            yield x, y


def turn(a, b, p):
    return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0])


def inside(a, v, b, p):
    values = turn(a, v, p), turn(v, b, p), turn(b, a, p)
    if turn(a, v, b):
        return min(values) >= 0 or max(values) <= 0
    return (turn(a, b, p) == 0 and min(a[0], b[0]) <= p[0] <= max(a[0], b[0])
            and min(a[1], b[1]) <= p[1] <= max(a[1], b[1]))


def rank(countries):
    owners, adjacency, grid = defaultdict(set), defaultdict(set), defaultdict(set)
    locked, rings = set(), []
    memberships, area_budget = defaultdict(list), []
    for index, country in enumerate(countries):
        for flat in country['r']:
            ring = [(round(x*100), round(y*100)) for x, y in zip(flat[::2], flat[1::2])]
            for p in ring:
                memberships[p].append(len(rings))
            # Limit the total swept area on each side, especially for narrow
            # countries and small detached territories.
            area_budget.append(.10 * abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(ring, ring[1:]+ring[:1]))))
            rings.append(ring)
            for a, b in zip(ring, ring[1:] + ring[:1]):
                if a == b:
                    locked.add(a)
                    continue
                owners[edge(a, b)].add(index)
                adjacency[a].add(b)
                adjacency[b].add(a)
                if abs(a[0]-b[0]) > 18000:
                    locked.update((a, b))
    for p, near in adjacency.items():
        pairs = [owners[edge(p, q)] for q in near]
        if (len(near) != 2 or len(pairs[0]) not in (1,2) or
                len(memberships[p]) != len(pairs[0]) or pairs[0] != pairs[1]):
            locked.add(p)
    # Anchor the geographic extent of offshore islands (and holes). Wholly
    # shared enclave rings retain the existing land-border protection.
    for ring in rings:
        if not any(p in locked for p in ring):
            if len(memberships[ring[0]]) == 2 or len(ring) <= 6:
                locked.update(ring)
            else:
                for axis in (0,1):
                    locked.add(min(ring,key=lambda p:p[axis]))
                    locked.add(max(ring,key=lambda p:p[axis]))
    for e in owners:
        if abs(e[0][0]-e[1][0]) < 18000:
            for cell in cells(*e):
                grid[cell].add(e)

    history, queue, levels = {}, [], {}
    def enqueue(v):
        if v in locked or len(adjacency[v]) != 2:
            return
        a, b = sorted(adjacency[v])
        if b in adjacency[a] or b[0]-a[0] > 18000:
            return
        scale = math.cos(math.radians(v[1]/100))
        dx, dy = (b[0]-a[0])*scale, b[1]-a[1]
        length2 = dx*dx + dy*dy
        if not length2:
            return
        error = 0
        # Bound displacement of every original sample, including past removals.
        for p in [v, *history.get(edge(a, v), ()), *history.get(edge(v, b), ())]:
            x, y = (p[0]-a[0])*scale, p[1]-a[1]
            t = max(0, min(1, (x*dx+y*dy)/length2))
            error = max(error, math.hypot(x-t*dx, y-t*dy))
        if error <= MAX_ERROR:
            heapq.heappush(queue, (error, v, a, b))

    for v in adjacency:
        enqueue(v)
    last = 1
    while queue:
        error, v, a, b = heapq.heappop(queue)
        if adjacency[v] != {a,b} or b in adjacency[a]:
            continue
        swept = abs(turn(a,v,b))
        if any(swept > area_budget[r] for r in memberships[v]):
            continue
        low = min(a[0],v[0],b[0]), min(a[1],v[1],b[1])
        high = max(a[0],v[0],b[0]), max(a[1],v[1],b[1])
        nearby = set().union(*(grid[cell] for cell in cells(low, high)))
        old = edge(a, v), edge(b, v)
        blocked = False
        for e in nearby.difference(old):
            c, d = e
            if (any(p not in (a,b) and inside(a,v,b,p) for p in e)
                    or (turn(a,b,c)*turn(a,b,d)<0 and turn(c,d,a)*turn(c,d,b)<0)):
                blocked = True
                break
        if blocked:
            continue
        for e in old:
            for cell in cells(*e):
                grid[cell].discard(e)
        new = edge(a,b)
        for r in memberships[v]:
            area_budget[r] -= swept
        for cell in cells(*new):
            grid[cell].add(new)
        history[new] = [v, *history.pop(old[0], ()), *history.pop(old[1], ())]
        adjacency[v].clear()
        adjacency[a].remove(v)
        adjacency[b].remove(v)
        adjacency[a].add(b)
        adjacency[b].add(a)
        last = max(last, math.ceil(100*error/MAX_ERROR))
        levels[(v[0]+18000)*18001+v[1]+9000] = last
        enqueue(a)
        enqueue(b)
    return levels
