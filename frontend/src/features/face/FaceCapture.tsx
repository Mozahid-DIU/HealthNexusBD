import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, ImageUp, LoaderCircle, ScanFace } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { TranslationKey } from '@/i18n'
import { describeFace, preloadFaceModels } from './faceDescriptor'

type Status = 'starting' | 'ready' | 'no-camera' | 'reading' | 'no-face' | 'many-faces' | 'failed'

const MESSAGE: Partial<Record<Status, TranslationKey>> = {
  'no-camera': 'face.noCamera',
  'no-face': 'face.noFace',
  'many-faces': 'face.manyFaces',
  failed: 'face.failed',
}

/**
 * Camera (or a chosen photo) → one face descriptor. `facing` picks the front camera for a
 * patient taking their own photo and the back camera for a doctor photographing a patient.
 */
export function FaceCapture({
  facing,
  actionLabel,
  busy,
  onDescriptor,
}: {
  facing: 'user' | 'environment'
  actionLabel: string
  busy?: boolean
  onDescriptor: (descriptor: number[]) => void
}) {
  const { t } = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>('starting')

  useEffect(() => {
    preloadFaceModels()
    let stream: MediaStream | null = null
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((tr) => tr.stop())
        stream = s
        if (video.current) {
          video.current.srcObject = s
          void video.current.play().catch(() => undefined)
        }
        setStatus('ready')
      })
      .catch(() => !cancelled && setStatus('no-camera'))
    if (!navigator.mediaDevices) setStatus('no-camera')
    return () => {
      cancelled = true
      stream?.getTracks().forEach((tr) => tr.stop())
    }
  }, [facing])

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

  const fromFile = (f: File | undefined) => {
    if (!f) return
    const img = new Image()
    img.onload = () => {
      void read(img).finally(() => URL.revokeObjectURL(img.src))
    }
    img.src = URL.createObjectURL(f)
  }

  const working = status === 'reading' || busy
  const message = MESSAGE[status]
  return (
    <div className="space-y-3">
      {status !== 'no-camera' && (
        <div className="relative overflow-hidden rounded-2xl bg-navy">
          <video ref={video} playsInline muted className={`aspect-[4/3] w-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`} />
          {/* An oval guide for where the face should be. */}
          <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[70%] w-[45%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-dashed border-white/70" />
          {(status === 'starting' || working) && (
            <span className="absolute inset-0 flex items-center justify-center bg-navy/50 text-sm font-semibold text-white">
              <LoaderCircle aria-hidden className="mr-2 h-5 w-5 motion-safe:animate-spin" />
              {status === 'starting' ? t('face.starting') : t('face.reading')}
            </span>
          )}
        </div>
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
        {status !== 'no-camera' && (
          <Button onClick={() => video.current && read(video.current)} disabled={working || status === 'starting'}>
            <Camera aria-hidden className="h-4 w-4" />
            {actionLabel}
          </Button>
        )}
        <Button variant="outline" onClick={() => file.current?.click()} disabled={working}>
          <ImageUp aria-hidden className="h-4 w-4" />
          {t('face.usePhoto')}
        </Button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          capture={facing}
          className="hidden"
          onChange={(e) => {
            fromFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
