"""Landscape canvas for the defense-slide diagrams: one whole diagram per slide, large bold text.

Boxes are placed by the caller; lines are routed on a 10-unit grid with A* so that they avoid every
box, never run on top of an unrelated line, and cross as few lines as possible. Lines of one group
(the same parent / target) may share a trunk. The canvas is 1860 units wide, which the slide shows
at 12.93 in, so a font size of 21 units is 10.5 pt on the slide.
"""
import heapq
import html
import random

GRID = 10
W, H = 1860, 846
DIRS = {'r': (1, 0), 'l': (-1, 0), 'b': (0, 1), 't': (0, -1)}
OPP = {'r': 'l', 'l': 'r', 'b': 't', 't': 'b'}


def esc(s):
    return html.escape(html.escape(s).replace('\n', '<br>'), quote=True)


class Router:
    """Orthogonal router. rects: name -> (x1, y1, x2, y2)."""

    def __init__(self, rects, w=W, h=H, margin=12, cross=40, bend=7, near=6, walls=(), spread=0, guard=0):
        self.nx, self.ny = int(w // GRID) + 1, int(h // GRID) + 1
        self.cross, self.bend, self.near, self.spread, self.guard = cross, bend, near, spread, guard
        self.kept = {}               # end zones (markers, labels) no other line may even cross
        self.blocked = set()
        for x1, y1, x2, y2 in rects.values():
            for i in range(int((x1 - margin) // GRID), int((x2 + margin) // GRID) + 2):
                for j in range(int((y1 - margin) // GRID), int((y2 + margin) // GRID) + 2):
                    if x1 - margin < i * GRID < x2 + margin and y1 - margin < j * GRID < y2 + margin:
                        self.blocked.add((i, j))
        self.walls = set(walls)      # (orientation, index): grid lines to keep off (lane borders)
        self.used = {'h': {}, 'v': {}}

    def route(self, starts, goals, group):
        """starts / goals: [(x, y, dir, stub)], dir = side the line leaves by. Returns (cost, points)."""
        best, came, heap, n, goal_at = {}, {}, [], 0, {}
        if len(starts) > 1:
            starts = [p for p in starts if self.port_free(p, group)]
        if len(goals) > 1:
            goals = [p for p in goals if self.port_free(p, group)]
        for gx, gy, gd, stub in goals:
            dx, dy = DIRS[gd]
            cell = (round(gx / GRID) + dx * stub, round(gy / GRID) + dy * stub)
            for d in DIRS:
                if d != gd:                   # arriving sideways is fine, the last stub then bends in
                    goal_at[(cell, d)] = (gx, gy)
        for sx, sy, sd, stub in starts:
            dx, dy = DIRS[sd]
            n += 1
            heapq.heappush(heap, (0, n, (round(sx / GRID) + dx * stub, round(sy / GRID) + dy * stub), sd, None, (sx, sy)))
        while heap:
            cost, _, cell, d, prev, origin = heapq.heappop(heap)
            key = (cell, d)
            if key in best:
                continue
            best[key], came[key] = cost, (prev, origin)
            if key in goal_at:
                pts, k = [goal_at[key]], key
                while k is not None:
                    pts.append((k[0][0] * GRID, k[0][1] * GRID))
                    k, origin = came[k]
                pts.append(origin)
                return cost, simplify(pts[::-1])
            for nd in DIRS:
                step = self.step(cell, d, nd, group, goal_at)
                if step is None:
                    continue
                dx, dy = DIRS[nd]
                n += 1
                heapq.heappush(heap, (cost + step, n, (cell[0] + dx, cell[1] + dy), nd, key, origin))
        return 9999, None

    def port_free(self, port, group):
        """No other line uses this port, or one closer than `spread` cells beside it."""
        x, y, d, stub = port
        dx, dy = DIRS[d]
        used, across = self.used['h' if dx else 'v'], self.used['v' if dx else 'h']
        cx, cy = round(x / GRID), round(y / GRID)
        return all(used.get((cx + dx * i + dy * s, cy + dy * i + dx * s)) in (None, group)
                   for i in range(stub + 1) for s in range(-self.spread, self.spread + 1)) and \
            all(across.get((cx + dx * i, cy + dy * i)) in (None, group) for i in range(1, self.guard + 1))

    def step(self, cell, d, nd, group, goal_at):
        """Cost of moving one cell in direction nd after arriving in direction d; None = not allowed."""
        if nd == OPP[d]:
            return None
        dx, dy = DIRS[nd]
        nc = (cell[0] + dx, cell[1] + dy)
        if not (0 <= nc[0] < self.nx and 0 <= nc[1] < self.ny) or (nc in self.blocked and (nc, nd) not in goal_at):
            return None
        if self.kept.get(nc) not in (None, group):
            return None
        o, p = ('h', 'v') if dx else ('v', 'h')
        mine = self.used[o].get(nc)
        if mine not in (None, group):
            return None
        cost = 0.6 if mine == group else 1.0
        if nd != d:                           # a bend must not sit on another line
            if self.used[o].get(cell) not in (None, group) or self.used[p].get(cell) not in (None, group):
                return None
            cost += self.bend
        if self.used[p].get(nc) not in (None, group):
            cost += self.cross
        for s in (1, -1, 2, -2):
            q = (nc[0], nc[1] + s) if o == 'h' else (nc[0] + s, nc[1])
            if self.used[o].get(q) not in (None, group):
                cost += self.near / abs(s)
        if (o, nc[1] if o == 'h' else nc[0]) in self.walls:
            cost += 12
        return cost

    def commit(self, pts, group):
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            o = 'h' if abs(x2 - x1) > abs(y2 - y1) else 'v'
            a, b = (round(x1 / GRID), round(y1 / GRID)), (round(x2 / GRID), round(y2 / GRID))
            for i in range(min(a[0], b[0]), max(a[0], b[0]) + 1):
                for j in range(min(a[1], b[1]), max(a[1], b[1]) + 1):
                    self.used[o][(i, j)] = group

    def keep(self, pts, group):
        """Reserve the first `guard` cells at both ends of a finished line."""
        for (x1, y1), (x2, y2) in ((pts[0], pts[1]), (pts[-1], pts[-2])):
            dx, dy = (x2 > x1) - (x2 < x1), (y2 > y1) - (y2 < y1)
            if abs(x2 - x1) > abs(y2 - y1):
                dy = 0
            else:
                dx = 0
            for i in range(1, self.guard + 1):
                self.kept[(round(x1 / GRID) + dx * i, round(y1 / GRID) + dy * i)] = group


def simplify(pts):
    """Drop repeated points and points in the middle of a straight run."""
    out = [pts[0]]
    for p in pts[1:]:
        if p == out[-1]:
            continue
        if len(out) > 1:
            (x0, y0), (x1, y1) = out[-2], out[-1]
            if (abs(x0 - x1) < .5 and abs(x1 - p[0]) < .5) or (abs(y0 - y1) < .5 and abs(y1 - p[1]) < .5):
                out[-1] = p
                continue
        out.append(p)
    return out


def square(pts):
    """Ports may sit a few units off the grid: move the first and last runs onto the port so they stay straight."""
    for _ in range(2):
        pts = [tuple(p) for p in pts[::-1]]           # end first, then start
        axis = 1 if abs(pts[1][0] - pts[0][0]) > abs(pts[1][1] - pts[0][1]) else 0
        old, new, i = pts[1][axis], pts[0][axis], 1
        while i < len(pts) - 1 and abs(pts[i][axis] - old) < .5:
            pts[i] = (pts[i][0], new) if axis else (new, pts[i][1])
            i += 1
    return simplify(pts)


def crossings(routes):
    """routes: [(group, pts)] -> the points where lines of different groups cross."""
    segs = [(g, a, b) for g, pts in routes for a, b in zip(pts, pts[1:])]
    hits = set()
    for i, (g1, a1, b1) in enumerate(segs):
        for g2, a2, b2 in segs[i + 1:]:
            v1, v2 = abs(a1[0] - b1[0]) < .5, abs(a2[0] - b2[0]) < .5
            if g1 == g2 or v1 == v2:
                continue
            (va, vb), (ha, hb) = ((a1, b1), (a2, b2)) if v1 else ((a2, b2), (a1, b1))
            if min(ha[0], hb[0]) < va[0] < max(ha[0], hb[0]) and min(va[1], vb[1]) < ha[1] < max(va[1], vb[1]):
                hits.add((va[0], ha[1]))
    return hits


def route_all(rects, jobs, tries=40, seed=1, fixed=(), **kw):
    """jobs: [(starts, goals, group)]; fixed: [(points, group)] already drawn. Tries several orders, keeps the cheapest. Returns (cost, [points])."""
    rng = random.Random(seed)
    order = best_order = list(range(len(jobs)))
    best, stuck = (1e9, None), {}
    for t in range(tries):
        if t and best[1] is not None and t % 4:
            order = list(best_order)
            order.insert(rng.randrange(len(order)), order.pop(rng.randrange(len(order))))
        elif t:
            order = rng.sample(order, len(order))
        r = Router(rects, **kw)
        for pts, group in fixed:
            r.commit(pts, group)
        for starts, goals, group in jobs:         # reserve fixed ports so no other line runs over them
            for ends in (starts, goals):
                if len(ends) == 1:
                    x, y, d, stub = ends[0]
                    r.commit([(x, y), (x + DIRS[d][0] * stub * GRID, y + DIRS[d][1] * stub * GRID)], group)
        total, out = 0, [None] * len(jobs)
        for k in order:
            cost, pts = r.route(*jobs[k])
            total += cost
            if pts is None:
                stuck[k] = stuck.get(k, 0) + 1
            if pts is None or total >= best[0]:
                break
            out[k] = pts
            r.commit(pts, jobs[k][2])
            r.keep(pts, jobs[k][2])
        if all(out) and total < best[0]:
            best, best_order = (total, [square(p) for p in out]), list(order)
    if best[1] is None:
        print('   no route for', [(jobs[k], n) for k, n in stuck.items()])
    return best


class Drawing:
    """Collects shapes and lines and writes a .drawio file."""

    def __init__(self, name, w=W, h=H):
        self.name, self.w, self.h, self.cells = name, w, h, []

    def shape(self, style, x, y, w, h, text=''):
        self.cells.append(f'<mxCell id="s{len(self.cells) + 2}" value="{esc(text)}" style="{style}html=1;" vertex="1" parent="1">'
                          f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')

    def text(self, x, y, w, h, t, size, align='center', extra=''):
        self.shape(f'text;align={align};verticalAlign=middle;fontSize={size};fontStyle=1;spacing=0;{extra}', x, y, w, h, t)

    def line(self, pts, style):
        way = ''.join(f'<mxPoint x="{x:.1f}" y="{y:.1f}"/>' for x, y in pts[1:-1])
        (sx, sy), (tx, ty) = pts[0], pts[-1]
        self.cells.append(f'<mxCell id="s{len(self.cells) + 2}" style="edgeStyle=none;html=1;rounded=0;{style}" edge="1" parent="1">'
                          f'<mxGeometry relative="1" as="geometry"><mxPoint x="{sx:.1f}" y="{sy:.1f}" as="sourcePoint"/>'
                          f'<mxPoint x="{tx:.1f}" y="{ty:.1f}" as="targetPoint"/><Array as="points">{way}</Array></mxGeometry></mxCell>')

    def save(self, path):
        path.write_text(
            f'<mxfile host="HealthNexus-generator"><diagram id="{self.name}" name="{self.name}"><mxGraphModel grid="0" page="1" '
            f'pageWidth="{self.w}" pageHeight="{self.h}" background="#ffffff"><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
            + ''.join(self.cells) + '</root></mxGraphModel></diagram></mxfile>', encoding='utf-8')
