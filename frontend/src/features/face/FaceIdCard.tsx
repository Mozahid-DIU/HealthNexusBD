import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ScanFace, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { FormError } from '@/components/ui/FormError'
import { ConfirmDialog } from '@/components/ui/Modal'
import { toast } from '@/stores/toast'
import { patientApi, patientKeys } from '@/features/patient/api'
import { FaceCapture } from './FaceCapture'

/**
 * The patient's emergency face ID: off by default, turned on with an informed choice and
 * one photo (which stays on the device), and off again at any time.
 */
export function FaceIdCard({ enrolled }: { enrolled: boolean }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [agreed, setAgreed] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: patientKeys.profile() })

  const enroll = useMutation({
    mutationFn: (descriptor: number[]) => patientApi.enrollFace(descriptor),
    onSuccess: async () => {
      setCapturing(false)
      setAgreed(false)
      await refresh()
      toast.success(t('face.enrolled'))
    },
  })
  const remove = useMutation({
    mutationFn: () => patientApi.removeFace(),
    onSuccess: async () => {
      await refresh()
      toast.success(t('face.removed'))
    },
    onSettled: () => setConfirmingRemove(false),
  })

  return (
    <Card as="section" aria-labelledby="face-heading">
      <CardHeader
        id="face-heading"
        title={t('face.title')}
        action={enrolled ? <Badge tone="success">{t('face.on')}</Badge> : <Badge>{t('face.off')}</Badge>}
      />
      <p className="text-sm text-slate">{t('face.body')}</p>

      {enrolled ? (
        <div className="mt-4 space-y-3">
          <p className="flex items-start gap-2 text-sm text-body">
            <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            {t('face.onBody')}
          </p>
          {remove.isError && <FormError error={remove.error} />}
          <Button variant="outline" size="sm" onClick={() => setConfirmingRemove(true)} disabled={remove.isPending}>
            {t('face.remove')}
          </Button>
          <ConfirmDialog
            open={confirmingRemove}
            tone="danger"
            busy={remove.isPending}
            title={t('face.removeTitle')}
            description={t('face.removeBody')}
            confirmLabel={t('face.remove')}
            onCancel={() => setConfirmingRemove(false)}
            onConfirm={() => remove.mutate()}
          />
        </div>
      ) : capturing ? (
        <div className="mt-4 space-y-3">
          {enroll.isError && <FormError error={enroll.error} />}
          <FaceCapture facing="user" actionLabel={t('face.saveMyFace')} busy={enroll.isPending} onDescriptor={(d) => enroll.mutate(d)} />
          <Button variant="ghost" size="sm" onClick={() => setCapturing(false)}>
            {t('face.cancel')}
          </Button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <ul className="list-disc space-y-1 pl-5 text-xs text-slate">
            <li>{t('face.point1')}</li>
            <li>{t('face.point2')}</li>
            <li>{t('face.point3')}</li>
          </ul>
          <label className="flex items-start gap-2 text-sm text-body">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 accent-brand" />
            {t('face.agree')}
          </label>
          <Button size="sm" disabled={!agreed} onClick={() => setCapturing(true)}>
            <ScanFace aria-hidden className="h-4 w-4" />
            {t('face.turnOn')}
          </Button>
        </div>
      )}
    </Card>
  )
}
