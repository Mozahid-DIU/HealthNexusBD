"""The whole class diagram on one landscape slide with large bold text.

Classes, attributes, operations and relations come from class_v3.py. A seeded search puts the boxes in five columns
so that related ones are close; slide_canvas routes the lines.
Usage: python slides_class_v3.py OUT_DIR [STEPS]   (STEPS > 1 searches for a new layout, 1 polishes the saved one)
"""
import json
import random
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import ImageFont

import class_v3 as model
from slide_canvas import GRID, H, W, Drawing, crossings, route_all

OUT = Path(sys.argv[1])
STEPS = int(sys.argv[2]) if len(sys.argv) > 2 else 0
LAYOUT = Path(__file__).with_name('slides_class_layout.json')
PEN = 'strokeColor=#000000;strokeWidth=2;'


def text_width(text, size):
    """Real width of bold Arial / Helvetica text."""
    return ImageFont.truetype('arialbd.ttf', size).getlength(text)


class Cls:
    FS, ROW, HEAD = 19, 22, 28
    GAP_MIN = 34

    def __init__(self):
        self.data = model.CLASSES
        self.names = list(self.data)
        self.links = [(a, b, kind, (ma, mb)) for a, b, kind, ma, mb in model.RELATIONS]
        self.width = {t: max([text_width(t, self.FS + 1)] + [text_width('+ ' + x, self.FS) for x in at + op]) + 22 for t, (at, op) in self.data.items()}
        self.height = {t: self.HEAD + 6 + self.ROW * len(at) + (8 + self.ROW * len(op) if op else 0) for t, (at, op) in self.data.items()}
        self.pairs = [(a, b) for a, b, *_ in self.links]

    def ports(self, r, n):
        """Candidate attachment points along the sides of a box."""
        x1, y1, x2, y2 = r
        ys = [round(y / GRID) * GRID for y in range(int(y1) + 24, int(y2) - 14, 10)]
        xs = [round(x / GRID) * GRID for x in range(int(x1) + 40, int(x2) - 30, 10)]
        return [(x1, y, 'l', n) for y in ys] + [(x2, y, 'r', n) for y in ys] + [(x, y1, 't', n) for x in xs] + [(x, y2, 'b', n) for x in xs]

    def jobs(self, rect):
        out = []
        for i, (a, b, kind, _) in enumerate(self.links):
            group = 'gen' if kind == 'gen' else f'assoc{i}'
            stub = 3 if kind == 'gen' else 4
            out.append((self.ports(rect[a], stub), self.ports(rect[b], stub), group))
        return out

    def draw(self, rect, paths):
        d, fs = Drawing('class'), self.FS
        for (a, b, kind, mult), pts in zip(self.links, paths):
            d.line(pts, {'gen': 'endArrow=block;endFill=0;endSize=18;', 'assoc': 'endArrow=none;',
                         'part': 'startArrow=diamondThin;startFill=1;startSize=20;endArrow=none;'}[kind] + PEN)
        for t, (at, op) in self.data.items():
            x1, y1, x2, y2 = rect[t]
            d.shape(f'rounded=0;fillColor=#ffffff;{PEN}', x1, y1, x2 - x1, y2 - y1)
            d.shape(f'rounded=0;fillColor=#DCE6F4;fontSize={fs + 1};fontStyle=1;spacing=0;{PEN}', x1, y1, x2 - x1, self.HEAD, t)
            y = y1 + self.HEAD + 3
            for i, item in enumerate(['- ' + x for x in at] + ['+ ' + x for x in op]):
                if op and i == len(at):
                    d.line([(x1, y + 4), (x2, y + 4)], f'endArrow=none;{PEN}')
                    y += 8
                d.text(x1 + 7, y, x2 - x1 - 10, self.ROW, item, fs, align='left')
                y += self.ROW
        for (_, _, kind, mult), pts in zip(self.links, paths):
            if kind != 'gen':
                self.mult(d, pts[0], pts[1], mult[0], past=20 if kind == 'part' else 0)
                self.mult(d, pts[-1], pts[-2], mult[1])
        d.save(OUT / 'class.drawio')

    def mult(self, d, at, towards, text, past=0):
        (x, y), (nx, ny), fs = at, towards, self.FS - 2
        w = text_width(text, fs) + 2
        if abs(nx - x) > abs(ny - y):
            d.text(x + 3 + past if nx > x else x - 3 - past - w, y - 23, w, 22, text, fs)
        else:
            d.text(x + 5, y + 2 + past if ny > y else y - 24 - past, w, 22, text, fs, align='left')


MODEL = Cls()
NCOL = 5


def rects(columns):
    """Columns of names -> box positions; spare height is shared between the boxes of a column."""
    widths = [max(MODEL.width[t] for t in col) for col in columns]
    side = 8.0
    gap = (W - 2 * side - sum(widths)) / (len(columns) - 1)
    out, x = {}, side
    for col, w in zip(columns, widths):
        free = H - 8 - sum(MODEL.height[t] for t in col)
        pad = free / max(1, len(col) - 1) if len(col) > 1 else 0
        pad = min(pad, 150)
        y = 4 + (free - pad * (len(col) - 1)) / 2
        for t in col:
            yy = round(y / GRID) * GRID
            out[t] = (x + (w - MODEL.width[t]) / 2, yy, x + (w + MODEL.width[t]) / 2, yy + MODEL.height[t])
            y += MODEL.height[t] + pad
        x += w + gap
    return out, gap


def rough(columns):
    """Cheap estimate: total line length, overfull columns, lines that must pass a column in between."""
    over = 0
    for col in columns:
        need = sum(MODEL.height[t] for t in col) + MODEL.GAP_MIN * (len(col) - 1)
        over += max(0, need - (H - 8))
    r, gap = rects(columns)
    where = {t: i for i, col in enumerate(columns) for t in col}
    total = over * 60 + max(0, 110 - gap) * 60
    seg = []
    for a, b in MODEL.pairs:
        ca, cb = where[a], where[b]
        ya, yb = (r[a][1] + r[a][3]) / 2, (r[b][1] + r[b][3]) / 2
        hop = abs(ca - cb)
        near = abs(columns[ca].index(a) - columns[cb].index(b)) if hop == 0 else 0
        total += abs(ya - yb) * 0.6 + (hop * 260 if hop else 120 + max(0, near - 1) * 260) + max(0, hop - 1) * 330
        seg.append((ca, ya, cb, yb, a, b))
    for i, (c1, y1, c2, y2, a, b) in enumerate(seg):          # rough crossings between the same two columns
        for d1, z1, d2, z2, p, q in seg[i + 1:]:
            if {a, b} & {p, q} or c1 == c2 or d1 == d2 or min(c1, c2) != min(d1, d2):
                continue
            u1, u2 = (y1, y2) if c1 < c2 else (y2, y1)
            v1, v2 = (z1, z2) if d1 < d2 else (z2, z1)
            if (u1 - v1) * (u2 - v2) < 0:
                total += 160
    return total


def exact(columns, tries):
    r, _ = rects(columns)
    jobs = MODEL.jobs(r)
    value, paths = route_all(r, jobs, tries=tries, margin=12, cross=45, near=5, bend=14, spread=2, guard=3)
    return value, paths, r


def anneal(seed):
    rng = random.Random(seed)
    names = MODEL.names[:]
    rng.shuffle(names)
    cols = [[] for _ in range(NCOL)]
    for t in sorted(names, key=lambda t: -MODEL.height[t]):
        min(cols, key=lambda c: sum(MODEL.height[x] + MODEL.GAP_MIN for x in c)).append(t)
    now = rough(cols)
    best = (now, cols)
    for i in range(STEPS):
        heat = 900 * (1 - i / STEPS) ** 2 + 4
        new = [c[:] for c in cols]
        a = rng.randrange(NCOL)
        if len(new[a]) < 2:
            continue
        k = rng.randrange(len(new[a]))
        if rng.random() < 0.5:
            b = rng.randrange(NCOL)
            j = rng.randrange(len(new[b]))
            new[a][k], new[b][j] = new[b][j], new[a][k]
        else:
            t = new[a].pop(k)
            b = rng.randrange(NCOL)
            new[b].insert(rng.randrange(len(new[b]) + 1), t)
        c = rough(new)
        if c < now or rng.random() < 2.718 ** ((now - c) / heat):
            cols, now = new, c
            if c < best[0]:
                best = (c, new)
    value, paths, _ = exact(best[1], 10)
    return value if paths else 1e9, best[1]


def polish(args):
    """Small swaps judged by the real router."""
    columns, seed = args
    rng = random.Random(seed)
    best, cols = exact(columns, 6)[0], columns
    for _ in range(40):
        new = [c[:] for c in cols]
        a, b = rng.randrange(NCOL), rng.randrange(NCOL)
        i, j = rng.randrange(len(new[a])), rng.randrange(len(new[b]))
        new[a][i], new[b][j] = new[b][j], new[a][i]
        if new == cols or rough(new) > rough(cols) + 900:
            continue
        v, paths, _ = exact(new, 4)
        if paths and v < best:
            best, cols = v, new
    return best, cols


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    if STEPS == 1:                           # only polish the saved layout
        start = json.loads(LAYOUT.read_text(encoding='utf-8'))
        with ProcessPoolExecutor() as ex:
            found = sorted(ex.map(polish, [(start, i) for i in range(8)]), key=lambda r: r[0])
        print('polish:', [round(v) for v, _ in found])
        LAYOUT.write_text(json.dumps(found[0][1], indent=1), encoding='utf-8')
    elif STEPS:
        with ProcessPoolExecutor() as ex:
            found = sorted(ex.map(anneal, range(16)), key=lambda r: r[0])
            print('search:', [round(v) for v, _ in found[:8]])
            found = sorted(ex.map(polish, [(c, i) for i, (_, c) in enumerate(found[:8])]), key=lambda r: r[0])
            print('polish:', [round(v) for v, _ in found])
        LAYOUT.write_text(json.dumps(found[0][1], indent=1), encoding='utf-8')
    columns = json.loads(LAYOUT.read_text(encoding='utf-8'))
    value, paths, r = exact(columns, 60)
    groups = [j[2] for j in MODEL.jobs(r)]
    print(f'class: {len(MODEL.names)} boxes, {len(MODEL.links)} lines, cost {value:.0f}, '
          f'{len(crossings(list(zip(groups, paths))))} crossings, column gap {rects(columns)[1]:.0f}, '
          f'font {MODEL.FS} ({MODEL.FS / 2:.1f} pt on the slide)')
    for col in columns:
        print('  ', col, round(sum(MODEL.height[t] for t in col)))
    MODEL.draw(r, paths)
