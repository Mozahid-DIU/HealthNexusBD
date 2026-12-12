"""The six sequence diagrams, each whole on one landscape slide with large bold text.

Same participants, messages and order as sequences_v3.py (imported from there). Column gaps follow the
width of the messages between them, and the rows are spread over the full slide height.
Usage: python slides_sequence_v3.py OUT_DIR   (then render with render-batch.mjs)
"""
import sys
import tempfile
from pathlib import Path

from slide_canvas import H, W, Drawing

OUT = Path(sys.argv[1])
sys.argv[1] = tempfile.mkdtemp()     # sequences_v3 writes the report versions when imported
import sequences_v3 as report  # noqa: E402

PEN = 'strokeColor=#000000;strokeWidth=2;'
CHAR = 0.56                          # average bold character width / font size
HEAD = 66                            # participant header height


class SlideSeq:
    def __init__(self, seq, name, fs):
        self.seq, self.name, self.fs = seq, name, fs
        self.parts, self.idx = seq.parts, seq.idx
        self.x = self.columns()
        self.items, self.unit = self.rows()

    def tw(self, text):
        return max(len(l) for l in text.split('\n')) * self.fs * CHAR

    def flat(self, steps, depth=0):
        """('msg'|'ret'|'self', a, b, text) and ('open', alt) / ('guard', text, first) / ('close',) events."""
        for s in steps:
            if s[0] != 'alt':
                yield s
                continue
            yield 'open', s, depth
            for i, (guard, sub) in enumerate(s[1]):
                yield 'guard', guard, i == 0
                yield from self.flat(sub, depth + 1)
            yield ('close',)

    def columns(self):
        """Smallest gaps that fit every label, then the spare width is shared out."""
        n = len(self.parts)
        gaps = [150.0] * (n - 1)
        for (_, l1, k1), i in zip(self.parts, range(n - 1)):
            _, l2, k2 = self.parts[i + 1]
            half = lambda l, k: self.tw(l) / 2 + (14 if k == 'box' else 0)
            gaps[i] = max(gaps[i], half(l1, k1) + half(l2, k2) + 16)
        self.tail = 0
        spans = []
        for s in self.flat(self.seq.steps):
            if s[0] in ('msg', 'ret'):
                a, b = sorted((self.idx[s[1]], self.idx[s[2]]))
                spans.append((b - a, a, b, self.tw(s[3]) + 34))
            elif s[0] == 'self':
                a, need = self.idx[s[1]], self.tw(s[3]) + 62
                if a < n - 1:
                    spans.append((1, a, a + 1, need))
                else:
                    self.tail = max(self.tail, need)
        for _, a, b, need in sorted(spans):
            lack = need - sum(gaps[a:b])
            if lack > 0:
                gaps[a:b] = [g + lack / (b - a) for g in gaps[a:b]]
        first = self.tw(self.parts[0][1]) / 2 + 40
        last = max(self.tail, self.tw(self.parts[-1][1]) / 2 + 40)
        spare = W - 8 - first - last - sum(gaps)
        self.spare = spare
        share = spare / (n + 1)
        xs = [4 + first + share]
        for g in gaps:
            xs.append(xs[-1] + g + share)
        return {p[0]: x for p, x in zip(self.parts, xs)}

    def rows(self):
        """Row heights in units; one unit is stretched so that the diagram fills the slide height."""
        y, items, stack = 1.25, [], []
        for s in self.flat(self.seq.steps):
            if s[0] == 'open':
                ids = self.seq.involved(s[1])
                frame = {'kind': 'alt', 'top': y - 0.62, 'ids': ids, 'guards': [], 'depth': s[2]}
                items.append(frame)
                stack.append(frame)
                y = frame['top']
            elif s[0] == 'guard':
                if not s[2]:
                    y -= 0.62
                stack[-1]['guards'].append((s[1], y))
                y += 1.86
            elif s[0] == 'close':
                frame = stack.pop()
                frame['bottom'] = y - 0.66
                y += 0.3
            else:
                items.append({'kind': s[0], 'a': s[1], 'b': s[2], 'text': s[3], 'y': y})
                y += 1.3 if s[0] == 'self' else 1.0
        self.total = y - 0.5
        return items, (H - 6 - HEAD) / self.total

    def py(self, u):
        return 2 + HEAD + u * self.unit

    def draw(self):
        d, fs = Drawing(self.name), self.fs
        bottom = H - 4
        for pid, label, kind in self.parts:
            x = self.x[pid]
            d.line([(x, 2 + HEAD), (x, bottom)], 'endArrow=none;dashed=1;strokeColor=#555555;strokeWidth=1.6;')
            if kind == 'actor':
                d.shape(f'shape=umlActor;outlineConnect=0;{PEN}', x - 13, 3, 26, 34)
                d.text(x - 80, 37, 160, 26, label, fs)
            else:
                w = self.tw(label) + 26
                d.shape(f'rounded=0;whiteSpace=wrap;fillColor=#E8EEF7;fontSize={fs};fontStyle=1;spacing=0;{PEN}', x - w / 2, 2, w, HEAD, label)
        for it in self.items:
            if it['kind'] == 'alt':
                self.frame(d, it)
        for part in ('label', 'line'):       # all labels first, so no label covers an arrow head
            for it in self.items:
                if it['kind'] != 'alt':
                    self.message(d, it, part)
        d.save(OUT / f'sequence-{self.name}.drawio')

    def frame(self, d, it):
        fs = self.fs
        xs = [self.x[p] for p in it['ids']]
        pad = 58 - it['depth'] * 16
        x1, x2, y1, y2 = max(3, min(xs) - pad), min(W - 3, max(xs) + pad), self.py(it['top']), self.py(it['bottom'])
        for m in self.items:                 # keep a self-call's label inside the frame
            if m['kind'] == 'self' and y1 < self.py(m['y']) < y2:
                x2 = min(W - 3, max(x2, self.x[m['a']] + 56 + self.tw(m['text'])))
        d.shape(f'rounded=0;fillColor=none;{PEN}', x1, y1, x2 - x1, y2 - y1)
        for i, (guard, gy) in enumerate(it['guards']):
            gy, gh = self.py(gy), fs * 1.3
            gx = x1
            if i == 0:
                d.shape(f'rounded=0;fillColor=#E8EEF7;fontSize={fs};fontStyle=1;{PEN}', x1, y1, 46, gh, 'alt')
                gx = x1 + 50
            else:
                d.line([(x1, gy), (x2, gy)], f'endArrow=none;dashed=1;{PEN}')
            text = f'[{guard}]'
            d.text(gx + 4, gy + 3, self.tw(text) + 6, gh - 3, text, fs, align='left', extra='fillColor=#ffffff;fontColor=#1F3864;')

    def message(self, d, it, part):
        fs, (xa, xb), y = self.fs, (self.x[it['a']], self.x[it['b']]), self.py(it['y'])
        w, h = self.tw(it['text']), fs * 1.15
        label = 'fillColor=#ffffff;'
        if it['kind'] == 'self':
            drop = min(26, self.unit * 0.8)
            top = y - drop * 0.5
            if part == 'line':
                d.line([(xa, top), (xa + 36, top), (xa + 36, top + drop), (xa, top + drop)], f'endArrow=block;endFill=1;endSize=9;{PEN}')
            else:
                d.text(xa + 44, top + drop / 2 - h / 2, w + 4, h, it['text'], fs, align='left', extra=label)
            return
        if part == 'label':
            d.text((xa + xb) / 2 - w / 2, y - h - 2, w, h, it['text'], fs, extra=label)
            return
        d.line([(xa, y), (xb, y)],
               f'endArrow=open;dashed=1;endSize=12;{PEN}' if it['kind'] == 'ret' else f'endArrow=block;endFill=1;endSize=9;{PEN}')


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for make, name in ((report.login, 'login'), (report.approval, 'approval'), (report.consent, 'consent'),
                       (report.visit, 'visit'), (report.upload, 'upload'), (report.emergency, 'emergency')):
        seq = make()
        for fs in range(26, 12, -1):         # the largest text that fits both ways
            s = SlideSeq(seq, name, fs)
            if s.spare >= 0 and s.unit >= fs * 1.32:
                break
        s.draw()
        print(f'{name}: font {fs} ({fs / 2:.1f} pt on the slide), row {s.unit:.0f}, {s.total:.0f} rows, spare {s.spare:.0f}')
