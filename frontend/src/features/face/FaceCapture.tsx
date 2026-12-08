import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, ImageUp, LoaderCircle, RotateCcw, ScanFace } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { TranslationKey } from '@/i18n'
import { IS_APP } from '@/lib/platform'
import { describeFace, preloadFaceModels } from './faceDescriptor'

type Status = 'idle' | 'starting' | 'ready' | 'reading' | 'no-face' | 'many-faces' | 'failed'

const MESSAGE: Partial<Record<Status, TranslationKey>> = {
  'no-face': 'face.noFace',
  'many-faces': 'face.manyFaces',
  failed: 'face.failed',
}

interface FaceCaptureProps {
  /** The front camera for a patient's own photo, the back camera for a doctor photographing a patient. */
  facing: 'user' | 'environment'
  actionLabel: string
  busy?: boolean
  onDescriptor: (descriptor: number[]) => void
}

/** The oval guide drawn over the camera view or the photo. */
function OvalGuide() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute left-1/2 top-1/2 h-[70%] w-[45%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-dashed border-white/80 shadow-[0_0_0_999px_rgba(15,27,45,0.35)]"
    />
  )
}

function Working({ label }: { label: string }) {
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-navy/55 text-sm font-semibold text-white">
      <LoaderCircle aria-hidden className="mr-2 h-5 w-5 motion-safe:animate-spin" />
      {label}
    </span>
  )
}

/**
 * Camera or photo → one face descriptor. In the Android app (and wherever a live camera
 * cannot start) it uses the phone's own camera app, which always works there; on the
 * website it shows a live view first.
 */
export function FaceCapture({ facing, actionLabel, busy, onDescriptor }: FaceCaptureProps) {
  const { t } = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [live, setLive] = useState(!IS_APP && Boolean(navigator.mediaDevices?.getUserMedia))
  const [status, setStatus] = useState<Status>(live ? 'starting' : 'idle')
  const [photo, setPhoto] = useState<string | null>(null)

  useEffect(() => {
    preloadFaceModels()
  }, [])

  // The website's live view; if it cannot start, fall back to the phone's camera app.
  useEffect(() => {
    if (!live) return
    let stream: MediaStream | null = null
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((tr) => tr.stop())
        stream = s
        if (video.current) {
          video.current.srcObject = s
          void video.current.play().catch(() => undefined)
        }
        setStatus('ready')
      })
      .catch(() => {
        if (cancelled) return
        setLive(false)
        setStatus('idle')
      })
    return () => {
      cancelled = true
      stream?.getTracks().forEach((tr) => tr.stop())
    }
  }, [facing, live])

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo)
  }, [photo])

  const read = async (source: HTMLVideoElement | HTMLImageElement) => {
    setStatus('reading')
    try {
      const result = await describeFace(source)
      if ('descriptor' in result) {
        setStatus('ready')
        onDescriptor(result.descriptor)
      } else setStatus(result.error)
    } catch {
      setStatus('failed')
    }
  }

  const fromFile = (file: File | undefined) => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPhoto(url)
    setStatus('reading')
    const img = new Image()
    img.onload = () => void read(img)
    img.onerror = () => setStatus('failed')
    img.src = url
  }

  const working = status === 'reading' || busy
  const message = MESSAGE[status]
  const workingLabel = busy && status !== 'reading' ? t('face.saving') : t('face.reading')
  const inputs = (
    <>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture={facing}
        className="hidden"
        onChange={(e) => {
          fromFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          fromFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </>
  )

  if (live) {
    return (
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-navy">
          <video ref={video} playsInline muted className={`aspect-[4/3] w-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`} />
          <OvalGuide />
          {(status === 'starting' || working) && <Working label={status === 'starting' ? t('face.starting') : workingLabel} />}
        </div>
        <p className="flex items-start gap-2 text-xs text-slate">
          <ScanFace aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          {t('face.tip')}
        </p>
        {message && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
            {t(message)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => video.current && read(video.current)} disabled={working || status === 'starting'}>
            <Camera aria-hidden className="h-4 w-4" />
            {actionLabel}
          </Button>
          <Button variant="outline" onClick={() => gallery.current?.click()} disabled={working}>
            <ImageUp aria-hidden className="h-4 w-4" />
            {t('face.usePhoto')}
          </Button>
        </div>
        {inputs}
      </div>
    )
  }

  // Photo mode: the phone's camera app opens; the photo is shown with the guide while it is read.
  return (
    <div className="space-y-3">
      {photo ? (
        <div className="relative overflow-hidden rounded-2xl bg-navy">
          <img src={photo} alt={t('face.photoAlt')} className="aspect-[4/3] w-full object-cover" />
          <OvalGuide />
          {working && <Working label={workingLabel} />}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => camera.current?.click()}
          disabled={working}
          className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-brand/30 bg-brand/5 text-brand transition active:scale-[0.99] hover:bg-brand/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand text-white shadow-brand">
            <Camera aria-hidden className="h-7 w-7" />
          </span>
          <span className="text-base font-bold">{t('face.takePhoto')}</span>
          <span className="max-w-[80%] text-xs text-slate">{t(facing === 'user' ? 'face.selfieHint' : 'face.patientHint')}</span>
        </button>
      )}

      <p className="flex items-start gap-2 text-xs text-slate">
        <ScanFace aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
        {t('face.tip')}
      </p>
      {message && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
          {t(message)}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {photo && (
          <Button onClick={() => camera.current?.click()} disabled={working}>
            <RotateCcw aria-hidden className="h-4 w-4" />
            {t('face.retake')}
          </Button>
        )}
        <Button variant="outline" onClick={() => gallery.current?.click()} disabled={working}>
          <ImageUp aria-hidden className="h-4 w-4" />
          {t('face.fromGallery')}
        </Button>
      </div>
      {inputs}
    </div>
  )
}
