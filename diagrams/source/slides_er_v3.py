"""The whole ER diagram on one landscape slide: the report's layout with larger letters.

Tables, keys, data types, foreign keys and cardinalities are read from backend/prisma/schema.prisma by erd_v3.py,
which also gives the four columns of tables. All 20 tables and every relation are shown, with every key and the
main columns of each table; the complete column list is in the report's ER diagram.
Usage: python slides_er_v3.py OUT_DIR   (then render with render-batch.mjs)
"""
import contextlib
import io
import itertools
import sys
import tempfile
from pathlib import Path

from PIL import ImageFont

from slide_canvas import H, W, Drawing, crossings, simplify

OUT = Path(sys.argv[1])
argv = sys.argv
sys.argv = ['erd_v3.py', str(Path(__file__).resolve().parents[2] / 'backend' / 'prisma' / 'schema.prisma'), tempfile.mkdtemp()]
with contextlib.redirect_stdout(io.StringIO()):
    import erd_v3 as erd  # noqa: E402
sys.argv = argv

FS, ROW, HEAD, KEY = 18, 21, 25, 56
PEN = 'strokeColor=#000000;strokeWidth=2;'
THIN = 'strokeColor=#000000;strokeWidth=1.2;'
BOLD = ImageFont.truetype('arialbd.ttf', FS)
MAIN = {                                    # columns shown besides every PK, FK and logical reference
    'admins': 'full_name admin_level', 'password_reset_tokens': 'code_hash expires_at',
    'audit_logs': 'action resource', 'notifications': 'type title body', 'push_devices': 'token lang',
    'nominees': 'name relation phone verified_at', 'doctor_registry': 'bmdc_number full_name',
    'lab_registry': 'license_number center_name', 'users': 'email phone password_hash role status',
    'patients': 'uhid full_name date_of_birth blood_group allergies chronic_diseases',
    'phone_verifications': 'phone code_hash expires_at', 'doctors': 'bmdc_number full_name specialization is_bmdc_verified',
    'diagnostic_labs': 'license_number center_name is_approved', 'access_sessions': 'kind status reason granted_at expires_at review_outcome',
    'otp_tokens': 'code_hash sent_to attempts expires_at is_used', 'medical_records': 'diagnosis symptoms content_encrypted follow_up_date created_at',
    'lab_reports': 'test_name file_ref_encrypted uploaded_at', 'prescriptions': 'medications recommended_tests notes',
    'ai_summaries': 'summary interaction_alerts allergy_alerts', 'record_chunks': 'source_kind source_id embedding'}
# free space under each table, for the lines that run between two tables
GAPS = {'doctor_registry': 18, 'lab_registry': 34, 'users': 46, 'patients': 20, 'doctors': 20, 'diagnostic_labs': 50, 'access_sessions': 20}
SIDE = (8, 70)                              # room left and right of the tables


def build():
    cols = {}
    for t, info in erd.tables.items():
        want = MAIN[t].split()
        assert all(any(c['name'] == w for c in info['cols']) for w in want), t
        cols[t] = [c for c in info['cols'] if c['pk'] or c['fk'] or c['name'] in want or (t, c['name']) in erd.LOGICAL]
    widths = []
    for group in erd.COLS:
        name = max(BOLD.getlength(c['name']) for t in group for c in cols[t]) + 14
        kind = max(BOLD.getlength(c['type']) for t in group for c in cols[t]) + 14
        widths.append((name, kind))
    gap = (W - sum(SIDE) - sum(KEY + a + b for a, b in widths)) / 3
    rect, x = {}, SIDE[0]
    for group, (a, b) in zip(erd.COLS, widths):
        free = H - 8 - sum(HEAD + ROW * len(cols[t]) for t in group)
        need = [GAPS.get(t, 20) for t in group[:-1]]
        extra = (free - sum(need)) / len(need)
        assert extra >= 0, (group, free, need)
        y = 4
        for i, t in enumerate(group):
            h = HEAD + ROW * len(cols[t])
            rect[t] = (x, y, x + KEY + a + b, y + h)
            y += h + (need[i] + extra if i < len(need) else 0)
        x += KEY + a + b + gap
    return cols, dict(zip(range(4), widths)), gap, rect


def main():
    cols, widths, gap, rect = build()

    def row(t, name):
        return rect[t][1] + HEAD + ROW * ([c['name'] for c in cols[t]].index(name) + 0.5)

    # Every line leaves its parent at the id row. Lines of one parent side with the same marker share one trunk; the trunks
    # of a gap (gap g lies right of column g) stand side by side, in the order that crosses least.
    links, trunks = [], {0: [], 1: [], 2: [], 3: []}
    for child, col, parent, how, *side in erd.LINKS:
        card = None if (child, col) in erd.LOGICAL else erd.cardinality(erd.rel_of[(child, col)])
        group = f'{parent} {card[0] if card else "ref"}'
        pc, cc = erd.COL_OF[parent], erd.COL_OF[child]
        ps = None if how == 'vert' else side[0] if how == 'same' else 'right' if cc > pc else 'left'
        legs = [] if how == 'vert' else [pc if ps == 'right' else pc - 1] + ([pc + 1] if how == 'two' else [])
        for g in legs:
            if group not in trunks[g]:
                trunks[g].append(group)
        links.append((child, col, parent, how, ps, card, group, legs))
    channel = (rect['diagnostic_labs'][3] + rect['access_sessions'][1]) / 2 + 12

    def path(link, xs):
        child, col, parent, how, ps, card, group, legs = link
        p, c = rect[parent], rect[child]
        if how == 'vert':
            mid = (p[0] + p[2]) / 2
            return [(mid, p[3]), (mid, c[1])] if p[1] < c[1] else [(mid, p[1]), (mid, c[3])]
        cs = ps if how == 'same' else 'left' if ps == 'right' else 'right'
        # an optional parent (o|) or a dashed reference starts above or below the || trunk, still in the id row
        optional_first = parent in ('doctors', 'patients')
        yp = row(parent, 'id') + (8 if card is None or (card[0] == 'o|') != optional_first else -8)
        yc, xp, xc = row(child, col), p[0 if ps == 'left' else 2], c[0 if cs == 'left' else 2]
        if how == 'two':
            x1, x2 = xs[legs[0], group], xs[legs[1], group]
            return simplify([(xp, yp), (x1, yp), (x1, channel), (x2, channel), (x2, yc), (xc, yc)])
        x = xs[legs[0], group]
        return simplify([(xp, yp), (x, yp), (x, yc), (xc, yc)])

    def places(order):
        xs = {}
        for g, names in order.items():
            left = max(r[2] for t, r in rect.items() if erd.COL_OF[t] == g)
            lo, hi = left + 30, (left + gap - 30 if g < 3 else W - 10)
            step = (hi - lo) / max(1, len(names) - 1)
            xs.update({(g, n): lo + step * i for i, n in enumerate(names)})
        return xs

    best = (1e9, None)
    for _ in range(3):                      # improve one gap at a time
        for g in trunks:
            for names in itertools.permutations(trunks[g]):
                order = {**trunks, g: list(names)}
                xs = places(order)
                drawn = [(l[6], path(l, xs)) for l in links]
                score = len(crossings(drawn)) + sum(abs(a[0] - b[0]) + abs(a[1] - b[1]) for _, p in drawn for a, b in zip(p, p[1:])) * 1e-5
                if score < best[0]:
                    best = (score, order)
            trunks = best[1]
    xs = places(trunks)
    links = [(l[5], path(l, xs), l[6]) for l in links]
    print('   trunks:', trunks)
    print(f'er: {len(cols)} tables, {sum(map(len, cols.values()))} columns, {len(links)} relations, gap {gap:.0f}, '
          f'{len(crossings([(g, p) for _, p, g in links]))} crossings, font {FS / 2} pt')

    d = Drawing('er')
    arrow = {'||': 'ERmandOne', 'o|': 'ERzeroToOne', 'o<': 'ERzeroToMany'}
    for card, pts, _ in links:
        d.line(pts, (f'startArrow={arrow[card[0]]};endArrow={arrow[card[1]]};startFill=0;endFill=0;startSize=11;endSize=11;'
                     if card else 'endArrow=none;startArrow=none;dashed=1;') + 'strokeColor=#000000;strokeWidth=1.8;')
    for t, cs in cols.items():
        x1, y1, x2, y2 = rect[t]
        name_w, _ = widths[erd.COL_OF[t]]
        d.shape(f'rounded=0;fillColor=#ffffff;{PEN}', x1, y1, x2 - x1, y2 - y1)
        d.shape(f'rounded=0;fillColor=#DCE6F4;fontSize={FS + 1};fontStyle=1;spacing=0;{PEN}', x1, y1, x2 - x1, HEAD, t)
        d.line([(x1, y1 + HEAD + ROW), (x2, y1 + HEAD + ROW)], f'endArrow=none;{THIN}')
        for lx in (x1 + KEY, x1 + KEY + name_w):
            d.line([(lx, y1 + HEAD), (lx, y2)], f'endArrow=none;{THIN}')
        for i, c in enumerate(cs):
            y = y1 + HEAD + i * ROW
            keys = ','.join(k for k, on in (('PK', c['pk']), ('FK', c['fk']), ('UK', c['uk'] and not c['pk'])) if on)
            d.text(x1 + 2, y, KEY - 4, ROW, keys, FS - 2, extra='fontColor=#1F3864;')
            d.text(x1 + KEY + 6, y, name_w - 8, ROW, c['name'], FS, align='left')
            d.text(x1 + KEY + name_w + 6, y, x2 - x1 - KEY - name_w - 8, ROW, c['type'], FS, align='left', extra='fontColor=#333333;')
    OUT.mkdir(parents=True, exist_ok=True)
    d.save(OUT / 'er.drawio')


if __name__ == '__main__':
    main()
