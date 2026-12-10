import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Spinner } from '@/components/ui/Feedback'

/** Page width in CSS pixels is the container's; this caps the canvas resolution. */
const MAX_PIXEL_RATIO = 2

/**
 * Draws a PDF's pages as images with pdf.js. Android's WebView (the patient app) and most
 * phone browsers can't show a PDF inside a page, so phones use this instead of an iframe.
 * pdf.js loads only when a report is first opened.
 */
export function PdfPages({ url, title }: { url: string; title: string }) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    let cancelled = false
    const container = box.current
    if (!container) return
    void (async () => {
      try {
        const [pdfjs, worker] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ])
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        const doc = await pdfjs.getDocument(url).promise
        const width = container.clientWidth || 320
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
        for (let n = 1; n <= doc.numPages && !cancelled; n++) {
          const page = await doc.getPage(n)
          const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio })
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          canvas.style.width = '100%'
          canvas.setAttribute('role', 'img')
          canvas.setAttribute('aria-label', `${title} – ${n}/${doc.numPages}`)
          canvas.className = 'rounded-lg border border-line bg-white'
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error('no canvas')
          await page.render({ canvasContext: ctx, viewport }).promise
          if (!cancelled) container.appendChild(canvas)
        }
        void doc.destroy()
        if (!cancelled) setState('ready')
      } catch {
        if (!cancelled) setState('failed')
      }
    })()
    return () => {
      cancelled = true
      container.replaceChildren()
    }
  }, [url, title])

  return (
    <div className="max-h-[70vh] overflow-y-auto">
      {state === 'loading' && (
        <div className="flex justify-center py-10">
          <Spinner label={t('files.opening')} />
        </div>
      )}
      {state === 'failed' && <p className="py-6 text-center text-sm text-slate">{t('files.viewerFailed')}</p>}
      <div ref={box} className="space-y-3" />
    </div>
  )
}
