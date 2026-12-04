import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Siren } from 'lucide-react'
import { translateApiError } from '@/lib/errors'
import { toast } from '@/stores/toast'
import { adminApi, adminKeys } from '../api'

/**
 * Mark an approved doctor as emergency department: a higher daily break-glass allowance
 * before the extra checks start. A switch, saved at once.
 */
export function EmergencyDeptSwitch({ doctorId, name, on }: { doctorId: string; name: string; on: boolean }) {
  // `name` makes the switch's accessible name unique when several doctors are listed.
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: (enabled: boolean) => adminApi.setEmergencyDept(doctorId, enabled),
    onSuccess: async (res) => {
      toast.success(res.data.isEmergencyDept ? t('admin.emergency.deptOn') : t('admin.emergency.deptOff'))
      await queryClient.invalidateQueries({ queryKey: adminKeys.applications() })
    },
    onError: (error) => toast.error(translateApiError(error, t)),
  })

  return (
    <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-line px-4 py-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Siren aria-hidden className="h-4 w-4 text-red-600" />
          {t('admin.emergency.deptLabel')}
        </p>
        <p className="text-xs text-slate">{t('admin.emergency.deptHint')}</p>
      </div>
      {/* The 44px button is the touch target; the track inside is the visible switch. */}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${t('admin.emergency.deptLabel')}: ${name}`}
        disabled={save.isPending}
        onClick={() => save.mutate(!on)}
        className="group inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
      >
        <span
          aria-hidden
          className={`relative inline-flex h-7 w-12 items-center rounded-full transition ${on ? 'bg-red-600' : 'bg-slate-300'}`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`}
          />
        </span>
      </button>
    </div>
  )
}
