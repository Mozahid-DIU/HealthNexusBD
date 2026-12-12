"""The whole use case diagram on one landscape slide, laid out like the report's version.

Actors, use cases and relations come from usecase_v3.py: Patient and Doctor on the left, Admin and Lab on the
right, the shared use cases in the middle. Every use case has its own row, and an actor stands level with the
gap between its own use cases and the shared ones, so no line has to run through another ellipse.
Usage: python slides_usecase_v3.py OUT_DIR   (then render with render-batch.mjs)
"""
import math
import sys
from pathlib import Path

from PIL import ImageFont

import usecase_v3 as report
from slide_canvas import Drawing

OUT = Path(sys.argv[1])
W, H, FS = 1860, 846, 20
BOX = (130, 3, 1730, 843)
PEN = 'strokeColor=#000000;strokeWidth=2;'
FONT = ImageFont.truetype('arialbd.ttf', FS)
LABEL = {k: v[0] if k == 'quickRx' else v[0].replace('\n', ' ') for k, v in report.UC.items()}

PATIENT = ['reg', 'profile', 'nominees', 'face', 'history', 'reports', 'notify', 'push', 'revoke', 'accessLog', 'chat']
SHARED = ['login', 'logout', 'reset', 'otp', 'command', 'regPro', 'search']
DOCTOR = ['request', 'chart', 'faceSearch', 'nomineeCode', 'breakGlass', 'ask', 'ai', 'myPatients', 'visit', 'prescribe']
ADMIN = ['verify', 'suspend', 'stats', 'audit', 'emergency', 'emergencyDept']
LAB = ['tests', 'upload', 'uploads']
ROWS = PATIENT + SHARED + DOCTOR
PITCH = (H - 8) / len(ROWS)



def row(i):
    return 4 + PITCH * (i + 0.5)


def width(u):
    return max(FONT.getlength(t) for t in LABEL[u].split('\n')) * 1.2 + 40


def height(u):
    return 28 + 24 * LABEL[u].count('\n')


def layout():
    """Use case -> (centre x, centre y). The outer columns bend towards the middle, as in the report."""
    pos = {}
    for group, first in ((PATIENT, 0), (DOCTOR, len(PATIENT) + len(SHARED))):
        n = len(group)
        for i, u in enumerate(group):
            away = (n - 1 - i if group is PATIENT else i) / (n - 1)       # 0 beside the shared rows, 1 at the edge
            pos[u] = 205 + 175 * math.sqrt(1 - (away * 0.97) ** 2) + width(u) / 2, row(first + i)
    for i, u in enumerate(SHARED):
        pos[u] = 985, row(len(PATIENT) + i)
    for group, ys in ((ADMIN, [58 + 49 * i for i in range(6)]), (LAB, [620, 690, 760])):
        n = len(group)
        for i, u in enumerate(group):
            away = (n - 1 - i if group is ADMIN else i) / (n - 1)
            pos[u] = 1650 - 130 * math.sqrt(1 - (away * 0.95) ** 2) - width(u) / 2, ys[i]
    pos['uhid'], pos['phone'] = (860, row(0)), (900, row(2))
    pos['allergy'], pos['quickRx'] = (860, row(len(ROWS) - 1)), (900, row(len(ROWS) - 3.1))
    return pos


ANCHOR = {'patient': (92, row(len(PATIENT) - 0.5)), 'doctor': (92, row(len(PATIENT) + len(SHARED) - 0.5)),
          'admin': (W - 92, row(len(PATIENT) - 0.5)), 'lab': (W - 92, row(len(PATIENT) + len(SHARED) - 0.5))}


def edge_point(c, u, towards):
    """Where the line from `towards` to the centre c meets the ellipse of u."""
    a, b = width(u) / 2, height(u) / 2
    dx, dy = towards[0] - c[0], towards[1] - c[1]
    t = 1 / math.hypot(dx / a, dy / b)
    return c[0] + dx * t, c[1] + dy * t


def through(p, q, c, u, clear=2):
    """True if the line p-q runs through (or within `clear` of) the ellipse of u."""
    a, b = width(u) / 2 + clear, height(u) / 2 + clear
    x1, y1, x2, y2 = (p[0] - c[0]) / a, (p[1] - c[1]) / b, (q[0] - c[0]) / a, (q[1] - c[1]) / b
    dx, dy = x2 - x1, y2 - y1
    t = max(0.0, min(1.0, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy)))
    return math.hypot(x1 + t * dx, y1 + t * dy) < 1


def main():
    pos = layout()
    assert set(pos) == set(report.UC), set(report.UC) ^ set(pos)
    lines = []
    for actor, u in report.ASSOC:
        near = -1 if actor in ('patient', 'doctor') else 1
        tip = (pos[u][0] + near * width(u) / 2, pos[u][1])
        lines.append((ANCHOR[actor], tip if u not in SHARED else edge_point(pos[u], u, ANCHOR[actor]), (u,)))
    rels = []
    for a, b, kind in report.REL:
        rels.append((edge_point(pos[a], a, pos[b]), edge_point(pos[b], b, pos[a]), (a, b), kind))
    hits = [(own, u) for p, q, own, *_ in lines + rels for u in pos if u not in own and through(p, q, pos[u], u)]
    names = list(pos)
    over = [(u, v) for i, u in enumerate(names) for v in names[i + 1:]
            if abs(pos[u][0] - pos[v][0]) < (width(u) + width(v)) / 2 and abs(pos[u][1] - pos[v][1]) < (height(u) + height(v)) / 2 + 1]
    print(f'use case: {len(pos)} use cases, {len(lines)} lines, {len(rels)} relations, font {FS / 2} pt; '
          f'lines through an ellipse: {hits}; overlaps: {over}')

    d = Drawing('usecase', W, H)
    d.shape(f'rounded=0;fillColor=none;{PEN}', BOX[0], BOX[1], BOX[2] - BOX[0], BOX[3] - BOX[1])
    d.text(1080, 12, 260, 32, 'HealthNexus BD', FS + 6)
    for p, q, _ in lines:
        d.line([p, q], 'endArrow=none;strokeColor=#222222;strokeWidth=1.5;')
    for p, q, _, kind in rels:
        d.line([p, q], f'endArrow=open;dashed=1;endSize=10;{PEN}')
        f = 0.5 if abs(q[1] - p[1]) < 5 else 0.68 if kind == 'include' else 0.42     # labels of neighbouring lines side by side
        m = p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f
        d.text(m[0] - 47, m[1] - 10, 94, 20, f'<<{kind}>>', FS - 2, extra='fillColor=#ffffff;')
    for u, (x, y) in pos.items():
        d.shape(f'ellipse;fillColor=#ffffff;fontSize={FS};fontStyle=1;spacing=0;spacingBottom=3;{PEN}', x - width(u) / 2, y - height(u) / 2, width(u), height(u), LABEL[u])
    for a, (x, y) in ANCHOR.items():
        cx = x - 36 if a in ('patient', 'doctor') else x + 36
        d.shape(f'shape=umlActor;outlineConnect=0;{PEN}', cx - 23, y - 26, 46, 78)
        d.text(cx - 55, y + 55, 110, 28, report.ACTORS[a][0], FS + 4)
    OUT.mkdir(parents=True, exist_ok=True)
    d.save(OUT / 'usecase.drawio')


if __name__ == '__main__':
    main()
