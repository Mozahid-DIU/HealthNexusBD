// Render every .drawio file in a folder to PNG with draw.io's own viewer, in one browser session.
// Usage: node render-batch.mjs <dir> [scale]
// (needs the playwright package; the diagram XML stays in the local browser page)
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const [dir, scale = '2'] = process.argv.slice(2)
const files = readdirSync(dir).filter((f) => f.endsWith('.drawio')).sort()
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 4000, height: 3000 }, deviceScaleFactor: Number(scale) })
for (const f of files) {
  const xml = readFileSync(join(dir, f), 'utf8')
  const cfg = JSON.stringify({ xml, highlight: 'none', nav: false, resize: true, toolbar: null, edit: null, lightbox: false })
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff}</style></head><body>
<div class="mxgraph" style="max-width:none" data-mxgraph='${cfg.replace(/&/g, '&amp;').replace(/'/g, '&#39;')}'></div>
<script src="https://viewer.diagrams.net/js/viewer-static.min.js"></script></body></html>`
  await page.setContent(html, { waitUntil: 'networkidle', timeout: 120000 })
  const svg = page.locator('.mxgraph svg').first()
  await svg.waitFor({ timeout: 60000 })
  await page.waitForTimeout(800)
  const box = await svg.boundingBox()
  const out = join(dir, f.replace(/\.drawio$/, '.png'))
  await page.screenshot({ path: out, clip: { x: box.x, y: box.y, width: box.width, height: box.height } })
  console.log(`${f} -> ${Math.round(box.width * scale)}x${Math.round(box.height * scale)}`)
}
await browser.close()
