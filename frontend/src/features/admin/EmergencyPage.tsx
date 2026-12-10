import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { CheckCheck, CircleCheck, Inbox } from 'lucide-react'
import { PageHeader } from '@/components/layout/dashboard/PageHeader'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/Feedback'
import { FormError } from '@/components/ui/FormError'
import { Pagination } from '@/components/ui/Pagination'
import { Segmented } from '@/components/ui/Segmented'
import { Textarea } from '@/components/ui/Textarea'
import type { TranslationKey } from '@/i18n'
import { useLanguage } from '@/i18n/useLanguage'
import { formatDateTime, initials } from '@/lib/format'
import { usePageParam } from '@/lib/usePageParam'
import { toast } from '@/stores/toast'
import { adminApi, adminKeys } from './api'
import type { EmergencySignals, EmergencyRow, EmergencyStatus } from './types'

const STATUSES: EmergencyStatus[] = ['pending', 'reviewed', 'all']

/** Each warning sign, its words and how loud it is. Reports and over-limit come first. */
const SIGNALS: Array<{ key: keyof EmergencySignals; label: TranslationKey; tone: BadgeTone }> = [
  { key: 'flaggedByPatient', label: 'admin.emergency.flaggedByPatient', tone: 'danger' },
  { key: 'overLimit', label: 'admin.emergency.overLimit', tone: 'danger' },
  { key: 'repeatPatient', label: 'admin.emergency.repeatPatient', tone: 'warning' },
  { key: 'noFollowUp', label: 'admin.emergency.noFollowUp', tone: 'warning' },
  { key: 'nightPattern', label: 'admin.emergency.nightPattern', tone: 'warning' },
]

const MIN_NOTE = 10

function ReviewActions({ row }: { row: EmergencyRow }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [misuse, setMisuse] = useState(false)
  const [note, setNote] = useState('')
  const review = useMutation({
    mutationFn: (outcome: 'ok' | 'misuse') => adminApi.reviewEmergency(row.id, outcome, outcome === 'misuse' ? note.trim() : undefined),
    onSuccess: async (res) => {
      toast.success(
        res.data.outcome === 'misuse'
          ? t('admin.emergency.savedMisuse', { name: row.doctor.fullName })
          : t('admin.emergency.savedOk'),
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.emergency() }),
        queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() }),
        queryClient.invalidateQueries({ queryKey: adminKeys.users() }),
      ])
    },
  })

  if (misuse) {
    return (
      <div className="mt-4 space-y-3 rounded-xl border border-red-200 bg-red-50/60 p-4">
        <Textarea
          label={t('admin.emergency.misuseNote')}
          placeholder={t('admin.emergency.misuseNotePlaceholder')}
          name={`misuse-${row.id}`}
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 300))}
          autoFocus
        />
        {review.isError && <FormError error={review.error} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" size="sm" onClick={() => setMisuse(false)} disabled={review.isPending}>
            {t('admin.emergency.cancel')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={note.trim().length < MIN_NOTE || review.isPending}
            onClick={() => review.mutate('misuse')}
          >
            {review.isPending ? t('admin.emergency.saving') : t('admin.emergency.confirmMisuse')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-4 space-y-2">
      {review.isError && <FormError error={review.error} />}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="outline"
          size="sm"
          className="border-red-300! text-red-700! hover:bg-red-50!"
          onClick={() => setMisuse(true)}
          disabled={review.isPending}
          aria-label={`${t('admin.emergency.misuse')}: ${row.doctor.fullName}`}
        >
          {t('admin.emergency.misuse')}
        </Button>
        <Button size="sm" onClick={() => review.mutate('ok')} disabled={review.isPending}>
          <CircleCheck aria-hidden className="h-4 w-4" />
          {review.isPending ? t('admin.emergency.saving') : t('admin.emergency.ok')}
        </Button>
      </div>
    </div>
  )
}

function EmergencyCard({ row }: { row: EmergencyRow }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const raised = SIGNALS.filter((s) => row.signals[s.key])
  const urgent = !row.review && (row.signals.flaggedByPatient || row.signals.overLimit)

  return (
    <li
      className={`rounded-2xl border bg-white p-5 shadow-card transition hover:shadow-soft ${
        urgent ? 'border-red-300 ring-2 ring-red-100' : 'border-line'
      }`}
    >
      <div className="flex flex-wrap items-start gap-4">
        <span
          aria-hidden
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-red-500 to-red-700 text-base font-bold text-white"
        >
          {initials(row.doctor.fullName)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-black text-ink">{row.doctor.fullName}</h3>
            {row.doctor.isEmergencyDept && <Badge tone="teal">{t('admin.emergency.emergencyDept')}</Badge>}
            {row.doctor.status === 'suspended' && <Badge tone="danger">{t('admin.emergency.suspended')}</Badge>}
          </div>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-slate">
            <span className="font-mono">{row.doctor.bmdcNumber}</span>
            <span>{t('admin.emergency.opened', { time: formatDateTime(row.grantedAt, lang) })}</span>
          </p>
          <p className="mt-1 text-sm text-body">
            <span className="font-semibold text-ink">{row.patient.fullName}</span>{' '}
            <span className="font-mono text-slate">{row.patient.uhid}</span>
          </p>
        </div>
        {row.review && (
          <Badge tone={row.review.outcome === 'misuse' ? 'danger' : 'success'}>
            {row.review.outcome === 'misuse' ? t('admin.emergency.reviewedMisuse') : t('admin.emergency.reviewedOk')}
          </Badge>
        )}
      </div>

      <figure className="mt-4 rounded-xl border-l-4 border-red-300 bg-surface-soft px-4 py-3">
        <figcaption className="text-xs font-bold uppercase tracking-wide text-slate">{t('admin.emergency.reasonLabel')}</figcaption>
        <blockquote className="mt-1 text-sm text-ink">{row.reason}</blockquote>
      </figure>

      <div className="mt-3" aria-label={t('admin.emergency.signalsLabel')}>
        {raised.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {raised.map((s) => (
              <li key={s.key}>
                <Badge tone={s.tone}>{t(s.label)}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate">{t('admin.emergency.noSignals')}</p>
        )}
      </div>

      {row.review ? (
        <p className="mt-3 text-xs text-slate">
          {t('admin.emergency.reviewedOn', { time: formatDateTime(row.review.at, lang) })}
          {row.review.note && <span className="text-body"> · {row.review.note}</span>}
        </p>
      ) : (
        <ReviewActions row={row} />
      )}
    </li>
  )
}

/** Admin: every break-glass emergency access, its warning signs, and the verdict. */
export function EmergencyPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [page, setPage] = usePageParam()
  const raw = params.get('status') as EmergencyStatus | null
  const status: EmergencyStatus = raw && STATUSES.includes(raw) ? raw : 'pending'

  const query = useQuery({
    queryKey: adminKeys.emergency(status, page),
    queryFn: () => adminApi.emergency(status, page),
    placeholderData: keepPreviousData,
  })
  const rows = query.data?.data ?? []

  return (
    <>
      <PageHeader
        title={t('admin.emergency.title')}
        description={t('admin.emergency.subtitle')}
        actions={
          <Segmented
            label={t('admin.emergency.filter')}
            value={status}
            onChange={(next) => setParams(next === 'pending' ? {} : { status: next })}
            options={STATUSES.map((s) => ({ value: s, label: t(`admin.emergency.${s}`) }))}
          />
        }
      />
      {query.isPending ? (
        <Card>
          <LoadingBlock lines={6} />
        </Card>
      ) : query.isError ? (
        <Card>
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={status === 'pending' ? <CheckCheck aria-hidden className="h-6 w-6" /> : <Inbox aria-hidden className="h-6 w-6" />}
            title={status === 'pending' ? t('admin.emergency.empty') : t('admin.emergency.emptyAll')}
            description={status === 'pending' ? t('admin.emergency.emptyBody') : undefined}
          />
        </Card>
      ) : (
        <>
          <ul className={`space-y-4 transition-opacity ${query.isPlaceholderData ? 'opacity-60' : ''}`}>
            {rows.map((row) => (
              <EmergencyCard key={row.id} row={row} />
            ))}
          </ul>
          {query.data?.meta && <Pagination meta={query.data.meta} onPageChange={setPage} disabled={query.isFetching} />}
        </>
      )}
    </>
  )
}
