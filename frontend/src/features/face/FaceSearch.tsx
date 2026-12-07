import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ScanFace } from 'lucide-react'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { ApiError } from '@/lib/api'
import { doctorApi } from '@/features/doctor/api'
import { FaceCapture } from './FaceCapture'

/**
 * For a patient who cannot say who they are (unconscious, brought by a stranger): the
 * doctor photographs them and, if one patient clearly matches, the usual emergency
 * options open for that UHID. The search is audited and limited per hour.
 */
export function FaceSearch({ onFound }: { onFound: (uhid: string) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const search = useMutation({
    mutationFn: (descriptor: number[]) => doctorApi.faceSearch(descriptor),
    onSuccess: (res) => {
      setOpen(false)
      onFound(res.data.uhid)
    },
  })
  const notFound = search.error instanceof ApiError && search.error.status === 404

  return (
    <>
      <button
        type="button"
        onClick={() => {
          search.reset()
          setOpen(true)
        }}
        className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-red-200 bg-red-50/50 px-4 py-3 text-left transition hover:border-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
          <ScanFace aria-hidden className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-ink">{t('face.searchTitle')}</span>
          <span className="block text-xs text-slate">{t('face.searchHint')}</span>
        </span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('face.searchTitle')} description={t('face.searchBody')}>
        <div className="space-y-3">
          {notFound ? (
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
              {t('face.noMatch')}
            </p>
          ) : (
            search.isError && <FormError error={search.error} />
          )}
          {open && <FaceCapture facing="environment" actionLabel={t('face.findPatient')} busy={search.isPending} onDescriptor={(d) => search.mutate(d)} />}
        </div>
      </Modal>
    </>
  )
}
