"""The four activity diagrams, each whole on one landscape slide, laid out like the report's versions.

Same lanes (side by side), same steps, decisions and wording as activities_v3.py, and the flow runs from top to
bottom. The boxes are wide with one line of text, so that the letters can be large on the slide.
Usage: python slides_activity_v3.py OUT_DIR   (then render with render-batch.mjs)
"""
import sys
from pathlib import Path

from PIL import ImageFont

from slide_canvas import H, W, Drawing, crossings, simplify

OUT = Path(sys.argv[1])
TOP = 38                                    # lane header
PEN = 'strokeColor=#000000;strokeWidth=2;'
SYSTEM = 'HealthNexus BD'
VERTICAL = 'tb'


class Activity:
    def __init__(self, name, fs, lanes, box, diamond):
        """lanes: [(name, right edge)]; box / diamond: (default width, height)."""
        self.name, self.fs, self.lanes = name, fs, lanes
        self.size = {'action': box, 'decision': diamond, 'start': (26, 26), 'end': (30, 30), 'bar': (0, 10)}
        self.nodes, self.edges, self.font = {}, [], ImageFont.truetype('arialbd.ttf', fs)

    def n(self, nid, kind, x, above, dy, text='', w=None, h=None):
        """Place a node dy units below the node `above` (None = the lane header)."""
        bw, bh = self.size[kind]
        self.nodes[nid] = {'kind': kind, 'x': x, 'above': above, 'dy': dy, 'text': text, 'w': w or bw, 'h': h or bh}

    def e(self, a, b, sides, label='', via=None):
        """sides 'rt' = leaves a's right side, enters b's top; via = x (or y) of the middle run of a Z or loop."""
        self.edges.append((a, b, sides, label, via))

    def settle(self):
        """Turn the dy chain into y positions, stretched so that the diagram fills the slide height."""
        def depth(n):
            return (0 if n['above'] is None else depth(self.nodes[n['above']])) + n['dy']
        room = min((H - 10 - n['h'] / 2 - TOP) / depth(n) for n in self.nodes.values())
        for n in self.nodes.values():
            n['y'] = TOP + depth(n) * room
        return room

    def rect(self, nid):
        n = self.nodes[nid]
        return n['x'] - n['w'] / 2, n['y'] - n['h'] / 2, n['x'] + n['w'] / 2, n['y'] + n['h'] / 2

    def port(self, nid, side, x=None):
        x1, y1, x2, y2 = self.rect(nid)
        cx = x if x is not None and self.nodes[nid]['kind'] == 'bar' else (x1 + x2) / 2
        return {'l': (x1, (y1 + y2) / 2), 'r': (x2, (y1 + y2) / 2), 't': (cx, y1), 'b': (cx, y2)}[side]

    def path(self, a, b, sides, via):
        (ax, ay), (bx, by) = self.port(a, sides[0], self.nodes[b]['x']), self.port(b, sides[1], self.nodes[a]['x'])
        first, last = sides[0] in VERTICAL, sides[1] in VERTICAL
        if first and last:
            mid = via or (ay + by) / 2
            pts = [(ax, ay), (ax, mid), (bx, mid), (bx, by)]
        elif not first and not last:
            mid = via or (ax + bx) / 2
            pts = [(ax, ay), (mid, ay), (mid, by), (bx, by)]
        else:
            pts = [(ax, ay), (ax, by) if first else (bx, ay), (bx, by)]
        return simplify(pts)

    def problems(self, paths):
        out, names = [], list(self.nodes)
        for i, a in enumerate(names):
            n, (x1, y1, x2, y2) = self.nodes[a], self.rect(a)
            lane = [l for (_, l), (_, r) in zip([('', 0)] + self.lanes, self.lanes) if l + 4 < x1 and x2 < r - 4]
            if not lane:
                out.append(f'{a} is not inside one lane')
            tw = max(self.font.getlength(t) for t in n['text'].split('\n'))
            th = self.fs * 1.2 * (n['text'].count('\n') + 1)
            room = n['w'] - 14 if n['kind'] == 'action' else n['w'] * (1 - 0.8 * th / n['h']) if n['kind'] == 'decision' else 999
            if tw > room:
                out.append(f'{a}: text {tw:.0f} in {room:.0f}')
            for b in names[i + 1:]:
                p = self.rect(b)
                if x1 < p[2] + 8 and p[0] < x2 + 8 and y1 < p[3] + 8 and p[1] < y2 + 8:
                    out.append(f'{a} too close to {b}')
            for (s, t, *_), pts in zip(self.edges, paths):
                for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                    if a not in (s, t) and max(min(ax, bx), x1 - 5) < min(max(ax, bx), x2 + 5) + .1 and max(min(ay, by), y1 - 5) < min(max(ay, by), y2 + 5) + .1:
                        out.append(f'line {s}>{t} touches {a}')
        for (s, t, *_), pts in zip(self.edges, paths):
            if abs(pts[-1][0] - pts[-2][0]) + abs(pts[-1][1] - pts[-2][1]) < 11:
                out.append(f'line {s}>{t}: no room for the arrow head')
        return out

    def build(self):
        stretch = self.settle()
        paths = [self.path(a, b, sides, via) for a, b, sides, _, via in self.edges]
        bad = self.problems(paths)
        print(f'{self.name}: {len(self.nodes)} nodes, {len(self.edges)} edges, font {self.fs / 2} pt, stretch {stretch:.2f}, '
              f'crossings {len(crossings([(e[1], p) for e, p in zip(self.edges, paths)]))}, {len(bad)} problems', *[f'\n   {b}' for b in bad])
        self.draw(paths)

    def draw(self, paths):
        d, fs, x0 = Drawing(f'activity-{self.name}'), self.fs, 2
        for name, x in self.lanes:
            d.shape(f'rounded=0;fillColor=#ffffff;{PEN}', x0, 2, x - x0, H - 4)
            d.shape(f'rounded=0;fillColor=#E8EEF7;{PEN}fontSize={fs + 3};fontStyle=1;', x0, 2, x - x0, TOP - 4, name)
            x0 = x
        for pts in paths:
            d.line(pts, f'endArrow=block;endFill=1;endSize={8 if fs > 18 else 6};{PEN}')
        words = f'fillColor=#ffffff;fontSize={fs};fontStyle=1;spacing=0;'
        looks = {'start': 'ellipse;fillColor=#000000;', 'bar': 'rounded=0;fillColor=#000000;',
                 'end': 'ellipse;shape=endState;fillColor=#000000;', 'action': 'rounded=1;arcSize=30;' + words, 'decision': 'rhombus;' + words}
        for nid, n in self.nodes.items():
            x1, y1, *_ = self.rect(nid)
            d.shape(looks[n['kind']] + PEN, x1, y1, n['w'], n['h'], n['text'])
        for (_, _, sides, label, _), pts in zip(self.edges, paths):
            if label:
                (x, y), lw, lh = pts[0], self.font.getlength(label) + 4, fs * 1.15
                lx, ly = {'l': (x - 8 - lw, y - lh - 1), 'r': (x + 6, y - lh - 1), 'b': (x + 8, y) if fs > 18 else (x + 16, y - 3), 't': (x + 8, y - lh)}[sides[0]]
                d.text(lx, ly, lw, lh, label, fs)
        d.save(OUT / f'activity-{self.name}.drawio')


def patient():
    a = Activity('patient', 21, [('Patient', 1320), (SYSTEM, W - 2)], (320, 36), (370, 60))
    m, s, y = 900, 440, 1590            # main flow and side column of the patient lane, system lane
    a.n('start', 'start', m, None, 20)
    a.n('phone', 'action', m, 'start', 44, 'Enter phone number')
    a.n('send', 'action', y, 'phone', 0, 'Send a code by SMS')
    a.n('code', 'action', m, 'send', 58, 'Enter the code')
    a.n('codeOk', 'decision', y, 'code', 52, 'Code correct?')
    a.n('retry', 'action', s, 'codeOk', 0, 'Try again (max 5 tries)')
    a.n('reg', 'action', m, 'codeOk', 76, 'Fill in details (email, NID optional)', w=430)
    a.n('valid', 'decision', y, 'reg', 52, 'Details valid?')
    a.n('fix', 'action', s, 'valid', 0, 'Correct the details')
    a.n('create', 'action', y, 'valid', 70, 'Create account & UHID')
    a.n('login', 'action', m, 'create', 40, 'Log in')
    a.n('cred', 'decision', y, 'login', 52, 'Password correct?')
    a.n('reset', 'action', s, 'cred', 0, 'Reset password with a code')
    a.n('dash', 'action', m, 'cred', 52, 'Open dashboard')
    a.n('fork', 'bar', 660, 'dash', 42, w=1290)
    tasks = ['Update\nprofile', 'View medical\nhistory', 'View lab\nreports', 'Deny / revoke\naccess', 'Ask the\nassistant', 'Check the\naccess log']
    for i, t in enumerate(tasks):
        a.n(f't{i}', 'action', 116 + i * 217.6, 'fork', 54, t, w=195, h=58)
    a.n('join', 'bar', 660, 'fork', 108, w=1290)
    a.n('logout', 'action', m, 'join', 42, 'Log out')
    a.n('end', 'end', m, 'logout', 48)
    a.e('start', 'phone', 'bt')
    a.e('phone', 'send', 'rl')
    a.e('send', 'code', 'bt')
    a.e('code', 'codeOk', 'rt')
    a.e('codeOk', 'retry', 'lr', 'No')
    a.e('retry', 'code', 'tl')
    a.e('codeOk', 'reg', 'bt', 'Yes')
    a.e('reg', 'valid', 'rt')
    a.e('valid', 'fix', 'lr', 'No')
    a.e('fix', 'reg', 'tl')
    a.e('valid', 'create', 'bt', 'Yes')
    a.e('create', 'login', 'lt')
    a.e('login', 'cred', 'rt')
    a.e('cred', 'reset', 'lr', 'No')
    a.e('reset', 'login', 'tl')
    a.e('cred', 'dash', 'br', 'Yes')
    a.e('dash', 'fork', 'bt')
    for i in range(6):
        a.e('fork', f't{i}', 'bt')
        a.e(f't{i}', 'join', 'bt')
    a.e('join', 'logout', 'bt')
    a.e('logout', 'end', 'bt')
    return a


def doctor():
    a = Activity('doctor', 18, [('Doctor', 770), (SYSTEM, 1255), ('Patient', W - 2)], (310, 27), (330, 43))
    m, s, y, p, q = 575, 190, 995, 1415, 1720
    a.n('reg', 'action', m, None, 21, 'Register with BMDC number')
    a.n('start', 'start', 330, 'reg', 0)
    a.n('bmdc', 'decision', y, 'reg', 37, 'BMDC number valid?', w=360)
    a.n('refused', 'action', s, 'bmdc', 0, 'Registration refused')
    a.n('end1', 'end', s, 'refused', 42)
    a.n('pending', 'action', y, 'bmdc', 58, 'Keep account pending')
    a.n('login', 'action', m, 'pending', 28, 'Log in after approval')
    a.n('search', 'action', m, 'login', 41, 'Search patient')
    a.n('found', 'decision', y, 'search', 37, 'Patient found?')
    a.n('recheck', 'action', s, 'found', 0, 'Check UHID / mobile number')
    a.n('active', 'decision', y, 'found', 67, 'Access already?')
    a.n('request', 'action', m, 'active', 36, 'Request access with a reason')
    a.n('otp', 'action', y, 'request', 27, 'Send OTP by SMS (valid 5 min)')
    a.n('receive', 'action', p, 'otp', 0, 'Get the OTP by SMS', w=250)
    a.n('agree', 'decision', p, 'receive', 49, 'Share records?', w=290)
    a.n('deny', 'action', q, 'agree', 0, 'Deny the request', w=220)
    a.n('end2', 'end', q, 'deny', 42)
    a.n('tell', 'action', p, 'agree', 58, 'Tell the doctor the OTP', w=260)
    a.n('enter', 'action', m, 'tell', 28, 'Enter the OTP')
    a.n('valid', 'decision', y, 'enter', 37, 'OTP correct?')
    a.n('retry', 'action', s, 'valid', 0, 'Try again (max 5 tries)')
    a.n('session', 'action', y, 'valid', 58, 'Open a 30 min session')
    a.n('chart', 'action', m, 'session', 28, 'View history & lab reports')
    a.n('visit', 'action', m, 'chart', 41, 'Record visit & prescription')
    a.n('save', 'action', y, 'visit', 28, 'Encrypt & save, notify patient')
    a.n('ai', 'action', m, 'save', 28, 'Generate AI summary')
    a.n('alert', 'decision', y, 'ai', 37, 'Allergy alert?')
    a.n('revise', 'action', s, 'alert', 0, 'Review alert & correct the visit', w=324)
    a.n('ends', 'action', y, 'alert', 58, 'Session ends', w=220)
    a.n('end3', 'end', m, 'ends', 0)
    a.e('start', 'reg', 'rl')
    a.e('reg', 'bmdc', 'rt')
    a.e('bmdc', 'refused', 'lr', 'No')
    a.e('refused', 'end1', 'bt')
    a.e('bmdc', 'pending', 'bt', 'Yes')
    a.e('pending', 'login', 'lt')
    a.e('login', 'search', 'bt')
    a.e('search', 'found', 'rt')
    a.e('found', 'recheck', 'lr', 'No')
    a.e('recheck', 'search', 'tl')
    a.e('found', 'active', 'bt', 'Yes')
    a.e('active', 'request', 'br', 'No')
    a.e('active', 'chart', 'rr', 'Yes', via=1234)
    a.e('request', 'otp', 'bl')
    a.e('otp', 'receive', 'rl')
    a.e('receive', 'agree', 'bt')
    a.e('agree', 'deny', 'rl', 'No')
    a.e('deny', 'end2', 'bt')
    a.e('agree', 'tell', 'bt', 'Yes')
    a.e('tell', 'enter', 'lt')
    a.e('enter', 'valid', 'rt')
    a.e('valid', 'retry', 'lr', 'No')
    a.e('retry', 'enter', 'tl')
    a.e('valid', 'session', 'bt', 'Yes')
    a.e('session', 'chart', 'lt')
    a.e('chart', 'visit', 'bt')
    a.e('visit', 'save', 'rt')
    a.e('save', 'ai', 'lt')
    a.e('ai', 'alert', 'rt')
    a.e('alert', 'revise', 'lr', 'Yes')
    a.e('revise', 'visit', 'tl')
    a.e('alert', 'ends', 'bt', 'No')
    a.e('ends', 'end3', 'lr')
    return a


def lab():
    a = Activity('lab', 22, [('Lab', 1080), (SYSTEM, W - 2)], (360, 37), (430, 60))
    m, s, y = 810, 260, 1470
    a.n('start', 'start', m, None, 20)
    a.n('reg', 'action', m, 'start', 46, 'Register with DGHS licence')
    a.n('lic', 'decision', y, 'reg', 48, 'Licence valid?')
    a.n('refused', 'action', s, 'lic', 0, 'Registration refused')
    a.n('end1', 'end', s, 'refused', 52)
    a.n('pending', 'action', y, 'lic', 68, 'Keep account pending')
    a.n('login', 'action', m, 'pending', 37, 'Log in after approval')
    a.n('search', 'action', m, 'login', 53, 'Search patient')
    a.n('found', 'decision', y, 'search', 48, 'Patient found?')
    a.n('recheck', 'action', s, 'found', 0, 'Check UHID / mobile number')
    a.n('tests', 'action', y, 'found', 68, 'Show prescribed tests')
    a.n('choose', 'action', m, 'tests', 37, 'Pick a test & attach the PDF')
    a.n('presc', 'decision', y, 'choose', 48, 'Test prescribed?')
    a.n('refusedUp', 'action', s, 'presc', 0, 'Upload refused')
    a.n('pdf', 'decision', y, 'presc', 80, 'PDF under 10 MB?')
    a.n('store', 'action', y, 'pdf', 68, 'Encrypt & store the report')
    a.n('notify', 'action', y, 'store', 53, 'Notify the patient')
    a.n('history', 'action', m, 'notify', 0, 'View upload history')
    a.n('end', 'end', s, 'history', 0)
    a.e('start', 'reg', 'bt')
    a.e('reg', 'lic', 'rt')
    a.e('lic', 'refused', 'lr', 'No')
    a.e('refused', 'end1', 'bt')
    a.e('lic', 'pending', 'bt', 'Yes')
    a.e('pending', 'login', 'lt')
    a.e('login', 'search', 'bt')
    a.e('search', 'found', 'rt')
    a.e('found', 'recheck', 'lr', 'No')
    a.e('recheck', 'search', 'tl')
    a.e('found', 'tests', 'bt', 'Yes')
    a.e('tests', 'choose', 'lt')
    a.e('choose', 'presc', 'rt')
    a.e('presc', 'refusedUp', 'lr', 'No')
    a.e('refusedUp', 'choose', 'tl')
    a.e('presc', 'pdf', 'bt', 'Yes')
    a.e('pdf', 'refusedUp', 'lb', 'No')
    a.e('pdf', 'store', 'bt', 'Yes')
    a.e('store', 'notify', 'bt')
    a.e('notify', 'history', 'lr')
    a.e('history', 'end', 'lr')
    return a


def admin():
    a = Activity('admin', 22, [('Admin', 1080), (SYSTEM, W - 2)], (380, 36), (360, 58))
    m, s, y = 790, 260, 1460
    a.n('start', 'start', m, None, 20)
    a.n('login', 'action', m, 'start', 44, 'Log in to the admin console')
    a.n('isAdmin', 'decision', y, 'login', 46, 'Admin account?', w=420)
    a.n('refused', 'action', s, 'isAdmin', 0, 'Access refused')
    a.n('end1', 'end', s, 'refused', 48)
    a.n('dash', 'action', y, 'isAdmin', 66, 'Show stats & pending list')
    a.n('review', 'action', m, 'dash', 35, 'Review doctor / lab application')
    a.n('approve', 'decision', m, 'review', 61, 'Approve?')
    a.n('activate', 'action', y, 'approve', 0, 'Activate the account')
    a.n('reason', 'action', s, 'approve', 48, 'Write the reason')
    a.n('reject', 'action', y, 'reason', 0, 'Reject the application')
    a.n('manage', 'action', m, 'reject', 58, 'Suspend or reactivate users')
    a.n('signout', 'action', y, 'manage', 33, 'Sign out the suspended user')
    a.n('emerg', 'action', m, 'signout', 33, 'Review break-glass access')
    a.n('misuse', 'decision', m, 'emerg', 61, 'Misuse?')
    a.n('suspendDoc', 'action', y, 'misuse', 0, 'Suspend the doctor, end the access', w=430)
    a.n('verdict', 'action', y, 'misuse', 50, 'Save the verdict')
    a.n('audit', 'action', m, 'verdict', 33, 'Check the audit log')
    a.n('logout', 'action', m, 'audit', 50, 'Log out')
    a.n('end', 'end', s, 'logout', 0)
    a.e('start', 'login', 'bt')
    a.e('login', 'isAdmin', 'rt')
    a.e('isAdmin', 'refused', 'lr', 'No')
    a.e('refused', 'end1', 'bt')
    a.e('isAdmin', 'dash', 'bt', 'Yes')
    a.e('dash', 'review', 'lt')
    a.e('review', 'approve', 'bt')
    a.e('approve', 'activate', 'rl', 'Yes')
    a.e('approve', 'reason', 'lt', 'No')
    a.e('reason', 'reject', 'rl')
    a.e('activate', 'manage', 'rr', via=1800)
    a.e('reject', 'manage', 'bt')
    a.e('manage', 'signout', 'bl')
    a.e('signout', 'emerg', 'br')
    a.e('emerg', 'misuse', 'bt')
    a.e('misuse', 'suspendDoc', 'rl', 'Yes')
    a.e('suspendDoc', 'verdict', 'bt')
    a.e('misuse', 'verdict', 'bl', 'No')
    a.e('verdict', 'audit', 'br')
    a.e('audit', 'logout', 'bt')
    a.e('logout', 'end', 'lr')
    return a


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for make in (patient, doctor, lab, admin):
        make().build()
