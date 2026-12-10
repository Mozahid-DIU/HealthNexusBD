"""Block diagram, deployment diagram and Gantt chart for the HealthNexus BD report, as plain draw.io files.

Usage: python figures_v3.py OUT_DIR   (then render each .drawio with drawio-render.mjs)
"""
import html
import sys
from datetime import date
from pathlib import Path

OUT = Path(sys.argv[1])
FS = 20


class Doc:
    def __init__(self, name):
        self.name, self.cells, self.n = name, [], 0

    def _id(self):
        self.n += 1
        return f'c{self.n}'

    def box(self, x, y, w, h, text='', style=''):
        cid = self._id()
        value = html.escape(text).replace('\n', '&lt;br&gt;')
        self.cells.append(f'<mxCell id="{cid}" value="{value}" style="rounded=0;whiteSpace=wrap;html=1;fontSize={FS};{style}" '
                          f'vertex="1" parent="1"><mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')
        return (x, y, w, h)

    def group(self, x, y, w, h, title):
        return self.box(x, y, w, h, title, 'fillColor=none;verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;')

    def text(self, x, y, w, h, text, style=''):
        return self.box(x, y, w, h, text, f'text;strokeColor=none;fillColor=none;{style}')

    def line(self, pts, label='', style='', both=False):
        cid = self._id()
        way = ''.join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in pts[1:-1])
        start = 'startArrow=classic;' if both else ''
        self.cells.append(f'<mxCell id="{cid}" value="{html.escape(label)}" style="edgeStyle=none;html=1;rounded=0;endArrow=classic;'
                          f'{start}fontSize={FS - 2};labelBackgroundColor=#ffffff;{style}" edge="1" parent="1">'
                          f'<mxGeometry relative="1" as="geometry"><mxPoint x="{pts[0][0]}" y="{pts[0][1]}" as="sourcePoint"/>'
                          f'<mxPoint x="{pts[-1][0]}" y="{pts[-1][1]}" as="targetPoint"/><Array as="points">{way}</Array>'
                          f'</mxGeometry></mxCell>')

    def xml(self, w, h):
        return (f'<mxfile host="app.diagrams.net"><diagram id="{self.name}" name="{self.name}"><mxGraphModel grid="1" gridSize="10" '
                f'page="1" pageWidth="{w}" pageHeight="{h}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
                + ''.join(self.cells) + '</root></mxGraphModel></diagram></mxfile>')


def row(d, labels, x0, width, y, w, h):
    gap = (width - len(labels) * w) / (len(labels) + 1)
    return [d.box(round(x0 + gap + i * (w + gap)), y, w, h, t) for i, t in enumerate(labels)]


# ================================================================ block diagram
def block():
    d = Doc('Block Diagram')
    X, GW = 20, 1460
    d.group(X, 10, GW, 130, 'Users')
    row(d, ['Patient', 'Doctor', 'Lab', 'Admin'], X, GW, 55, 280, 60)
    # three client apps: the public site, the patient Android app around it, the separate admin console
    d.group(X, 200, 860, 260, 'Public Website (React)')
    row(d, ['Landing &\nLogin', 'Patient\nDashboard', 'Doctor\nDashboard', 'Lab\nDashboard'], X, 860, 248, 180, 86)
    row(d, ['Health\nAssistant', 'Command Bar\n(voice / text)', 'Face ID\n(camera)'], X, 860, 352, 200, 86)
    d.group(900, 200, 270, 260, 'Android App')
    d.box(930, 248, 210, 86, 'Patient App\n(Capacitor)')
    d.box(930, 352, 210, 86, 'Push\nNotifications')
    d.group(1190, 200, 290, 260, 'Admin Console (React)')
    d.box(1225, 248, 220, 86, 'Admin Panel')
    d.box(1225, 352, 220, 86, 'Emergency\nReview')
    d.group(X, 520, GW, 400, 'Server (Node.js + Express)')
    row(d, ['Login, Roles &\nPhone Verification', 'OTP Consent\n& Sessions', 'Emergency Access\n(nominees, break-glass)',
            'Records &\nPrescriptions', 'Lab Report\nUpload'], X, GW, 570, 250, 90)
    row(d, ['AI Summary,\nAlerts & Chat', 'Ask the Chart\n(RAG)', 'HealthNexus-Med\nPrescription Parser',
            'Command Bar\n(intent)', 'Face ID\nMatching'], X, GW, 685, 250, 90)
    row(d, ['Notifications\n& Reminders', 'Push Sender\n(FCM)', 'Doctor / Lab\nVerification', 'Encryption &\nAudit Log'],
        X, GW, 800, 250, 90)
    d.group(X, 980, 560, 250, 'Data')
    row(d, ['PostgreSQL\n(Neon)', 'File Storage\n(Cloudinary)'], X, 560, 1055, 220, 100)
    d.group(620, 980, 860, 250, 'External Services')
    row(d, ['Gemini AI', 'HealthNexus-Med\n(Modal)', 'Firebase Cloud\nMessaging'], 620, 860, 1025, 240, 76)
    row(d, ['SMS Gateway\n(BulkSMSBD)', 'Email Relay\n(Apps Script)'], 620, 860, 1125, 240, 76)
    d.line([(750, 140), (750, 200)], 'HTTPS', both=True)
    d.line([(750, 460), (750, 520)], 'REST API (JSON)', both=True)
    d.line([(300, 920), (300, 980)], 'Prisma ORM', both=True)
    d.line([(1050, 920), (1050, 980)], 'HTTPS', both=True)
    return d.xml(1500, 1250)


# ================================================================ deployment
def deployment():
    d = Doc('Deployment')
    # clients
    d.box(40, 100, 260, 96, 'Android App (APK)\nCapacitor WebView')
    d.box(40, 260, 260, 96, 'Web Browser\n(patient, doctor, lab)')
    d.box(40, 440, 260, 96, "Admin's Browser")
    # Vercel: two separate sites
    d.group(430, 70, 420, 500, 'Vercel (CDN)')
    d.box(460, 120, 360, 250, 'Public Site\n(React static build)\nhealthnexus-bd.vercel.app')
    d.box(460, 430, 360, 116, 'Admin Console\n(React static build)\nhealthnexus-bd-admin.vercel.app')
    d.line([(300, 148), (460, 148)])
    d.text(305, 108, 150, 36, 'live site', 'align=center;fontSize=18;')
    d.line([(300, 308), (460, 308)])
    d.text(305, 268, 150, 36, 'HTTPS', 'align=center;fontSize=18;')
    d.line([(300, 488), (460, 488)])
    d.text(305, 448, 150, 36, 'HTTPS', 'align=center;fontSize=18;')
    # Render API; every client calls it directly over a shared line on the left
    d.group(430, 650, 420, 210, 'Render (Ohio)')
    d.box(480, 710, 320, 120, 'Node.js API\n(Express + Prisma)')
    for y in (148, 308, 488):
        d.line([(40, y), (20, y), (20, 790)], '', 'endArrow=none;')
    d.line([(20, 790), (480, 790)])
    d.text(40, 796, 380, 30, 'REST API + JWT (HTTPS)', 'align=left;')
    # outside services the API calls
    services = ['Firebase Cloud Messaging\n(push to the app)', 'Neon PostgreSQL', 'Cloudinary\n(encrypted PDFs)',
                'Google Gemini API\n(AI, embeddings, Rx fallback)', 'Modal: HealthNexus-Med\n(prescription model)',
                'BulkSMSBD (SMS)', 'Google Apps Script\n(email relay to Gmail)']
    for i, s in enumerate(services):
        y = 70 + i * 112
        d.box(1080, y, 360, 80, s)
        d.line([(800, 770), (960, 770), (960, y + 40), (1080, y + 40)])
    # FCM delivers the push to the Android app
    d.line([(1260, 70), (1260, 30), (170, 30), (170, 100)])
    d.text(560, 0, 260, 30, 'push notification', 'align=center;fontSize=18;')
    # GitHub: deploys on push to main; Actions keeps the API awake and builds the APK
    d.box(480, 960, 320, 80, 'GitHub\n(main branch)')
    d.line([(640, 960), (640, 830)], '', 'dashed=1;')
    d.text(650, 880, 150, 30, 'auto deploy', 'align=left;')
    d.line([(800, 1000), (900, 1000), (900, 610), (640, 610), (640, 570)], '', 'dashed=1;jumpStyle=arc;jumpSize=14;')
    d.text(660, 576, 200, 30, 'auto deploy', 'align=left;')
    d.box(40, 960, 260, 80, 'GitHub Actions\n(health check, APK build)')
    d.line([(300, 1000), (400, 1000), (400, 810), (480, 810)], '', 'dashed=1;')
    d.text(60, 890, 330, 30, 'health check (every 5 min)', 'align=right;')
    return d.xml(1460, 1050)


# ================================================================ gantt chart
def gantt():
    d = Doc('Gantt Chart')
    start, end = date(2026, 6, 22), date(2026, 12, 22)
    X0, X1, top, RH = 300, 1480, 60, 48
    px = lambda day: round(X0 + (day - start).days / (end - start).days * (X1 - X0))
    # The phases and dates of the timeline table in report/source/ch1.py (Section 1.6).
    tasks = [
        ('1. Planning', date(2026, 6, 22), date(2026, 7, 12)),
        ('2. Mid-defense', date(2026, 7, 13), date(2026, 7, 23)),
        ('3. UI/UX design', date(2026, 7, 24), date(2026, 8, 12)),
        ('4. Backend', date(2026, 8, 12), date(2026, 8, 30)),
        ('5. Security and testing', date(2026, 9, 1), date(2026, 10, 19)),
        ('6. Frontend', date(2026, 10, 19), date(2026, 11, 14)),
        ('7. AI and deployment', date(2026, 11, 14), date(2026, 11, 24)),
        ('8. Report', date(2026, 11, 20), date(2026, 11, 30)),
        ('9. Version 2', date(2026, 12, 4), date(2026, 12, 10)),
    ]
    bottom = top + RH * len(tasks)
    d.box(20, top - 50, X1 - 20, bottom - top + 50, '', 'fillColor=none;')
    d.text(30, top - 50, X0 - 40, 50, 'Task', 'align=left;fontStyle=1;')
    d.line([(20, top), (X1, top)], '', 'endArrow=none;')
    d.line([(X0, top - 50), (X0, bottom)], '', 'endArrow=none;')
    for mo in range(7, 13):
        x = px(date(2026, mo, 1))
        d.line([(x, top - 50), (x, bottom)], '', 'endArrow=none;strokeColor=#bbbbbb;')
        d.text(x + 4, top - 50, 120, 50, date(2026, mo, 1).strftime('%b'), 'align=left;fontStyle=1;')
    for i, (name, a, b) in enumerate(tasks):
        y = top + i * RH
        d.text(30, y, X0 - 40, RH, name, 'align=left;')
        x1 = px(a)
        d.box(x1, y + 10, max(px(b) - x1, 8), RH - 20, '', 'fillColor=#dae8fc;strokeColor=#6c8ebf;')
    milestones = [('M1 Proposal', date(2026, 7, 1)), ('M2 Mid-defense', date(2026, 7, 23)),
                  ('M3 Backend done', date(2026, 8, 30)), ('M4 Live', date(2026, 11, 19)),
                  ('M5 Report submitted', date(2026, 11, 30)), ('M6 Version 2 live', date(2026, 12, 10)),
                  ('M7 Final defense', date(2026, 12, 13))]
    my = bottom + 30
    d.text(30, my - 10, X0 - 40, 40, 'Milestones', 'align=left;fontStyle=1;')
    LATE_END = 1200   # M4-M7 fall within three weeks: their labels stack left of them, joined by thin leaders
    for i, (name, day) in enumerate(milestones):
        x = px(day)
        d.box(x - 10, my, 20, 20, '', 'rhombus;fillColor=#000000;')
        lw = len(name) * 10 + 20
        if i < 3:
            d.text(x - lw / 2, my + 22 + (i % 2) * 26, lw, 26, name, 'align=center;fontSize=18;')
            continue
        ly = my + 26 + (i - 3) * 28
        d.text(LATE_END - lw, ly, lw, 26, name, 'align=right;fontSize=18;')
        d.line([(x, my + 20), (x, ly + 13), (LATE_END + 6, ly + 13)], '', 'endArrow=none;strokeColor=#888888;')
    return d.xml(1500, my + 150)


OUT.mkdir(parents=True, exist_ok=True)
for name, fn in [('Block', block), ('Deployment', deployment), ('Gantt', gantt)]:
    (OUT / f'{name}.drawio').write_text(fn(), encoding='utf-8')
print('ok')
