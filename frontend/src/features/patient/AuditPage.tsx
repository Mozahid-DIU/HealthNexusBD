import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Flag, ScrollText, Siren } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { toast } from '@/stores/toast'
import { PageHeader } from '@/components/layout/dashboard/PageHeader'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/Feedback'
import { Pagination } from '@/components/ui/Pagination'
import { useLanguage } from '@/i18n/useLanguage'
import { formatDateTime, formatLongDate, todayIso } from '@/lib/format'
import { patientApi, patientKeys } from './api'
import { auditDescription } from './text'
import type { AuditEntry, EmergencyInfo } from './types'
import { useClampPage, usePageParam } from '@/lib/usePageParam'

const DAY_MS = 86_400_000

/** Entries in order, split into Bangladesh calendar days (the API sends newest first). */
function groupByDay(entries: AuditEntry[]): Array<{ day: string; entries: AuditEntry[] }> {
  return entries.reduce<Array<{ day: string; entries: AuditEntry[] }>>((groups, entry) => {
    const date = new Date(entry.at)
    const day = Number.isNaN(date.getTime()) ? '' : todayIso(date)
    const last = groups[groups.length - 1]
    return last && last.day === day
      ? [...groups.slice(0, -1), { day, entries: [...last.entries, entry] }]
      : [...groups, { day, entries: [entry] }]
  }, [])
}

const ROLE_TONE: Record<AuditEntry['role'], BadgeTone> = {
  doctor: 'brand',
  lab: 'teal',
  admin: 'warning',
  patient: 'neutral',
}

/**
 * The emergency details on the entry that opened emergency access: why, and a way to
 * tell the admin it was not right (once).
 */
function EmergencyDetails({ info }: { info: EmergencyInfo }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const report = useMutation({
    mutationFn: () => patientApi.flagEmergency(info.sessionId),
    onSuccess: async () => {
      toast.success(t('patient.audit.reportedToast'))
      await queryClient.invalidateQueries({ queryKey: ['patient', 'audit'] })
    },
  })
  return (
    <div className="mt-2 space-y-2">
      {info.reason && <p className="text-sm text-red-900/80">{t('patient.audit.reason', { reason: info.reason })}</p>}
      {report.isError && <FormError error={report.error} />}
      {info.flaggedAt ? (
        <Badge tone="warning">
          <Flag aria-hidden className="h-3 w-3" />
          {t('patient.audit.reported')}
        </Badge>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="border-red-300! text-red-700! hover:bg-red-50!"
          disabled={report.isPending}
          onClick={() => report.mutate()}
        >
          <Flag aria-hidden className="h-3.5 w-3.5" />
          {report.isPending ? t('patient.audit.reporting') : t('patient.audit.report')}
        </Button>
      )}
    </div>
  )
}

export function AuditPage() {
  const { t } = useTranslation()
  const lang = useLanguage()
  const [page, setPage] = usePageParam()
  const audit = useQuery({
    queryKey: patientKeys.audit(page),
    queryFn: () => patientApi.audit(page),
    placeholderData: keepPreviousData,
  })
  useClampPage(page, audit.data?.meta, setPage)

  const today = todayIso()
  const yesterday = todayIso(new Date(Date.now() - DAY_MS))
  const dayLabel = (day: string, sample: string) =>
    day === today ? t('patient.audit.today') : day === yesterday ? t('patient.audit.yesterday') : formatLongDate(sample, lang)

  return (
    <>
      <PageHeader title={t('patient.audit.title')} description={t('patient.audit.subtitle')} />
      {audit.isPending ? (
        <Card>
          <LoadingBlock lines={6} />
        </Card>
      ) : audit.isError ? (
        <Card>
          <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />
        </Card>
      ) : audit.data.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ScrollText aria-hidden className="h-6 w-6" />}
            title={t('patient.audit.empty')}
            description={t('patient.audit.emptyBody')}
          />
        </Card>
      ) : (
        <>
          <Card padding="none" className="overflow-hidden">
            {groupByDay(audit.data.data).map((group) => (
              <section
                key={group.day || 'unknown'}
                aria-label={dayLabel(group.day, group.entries[0].at) || undefined}
                className="border-b border-line last:border-b-0"
              >
                {group.day && (
                  <h2 className="border-b border-line bg-surface-soft px-5 py-2 text-xs font-bold text-slate sm:px-6">
                    {dayLabel(group.day, group.entries[0].at)}
                  </h2>
                )}
                <ol className="divide-y divide-line">
                  {group.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className={`flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-start sm:gap-4 sm:px-6 ${
                        entry.emergency ? 'border-l-4 border-l-red-500 bg-red-50/50' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                          <span className="truncate">{entry.by}</span>
                          <Badge tone={ROLE_TONE[entry.role]}>{t(`roles.${entry.role}`)}</Badge>
                          {entry.emergency && (
                            <Badge tone="danger">
                              <Siren aria-hidden className="h-3 w-3" />
                              {entry.emergency.kind === 'nominee' ? t('patient.audit.viaNominee') : t('patient.audit.emergencyBadge')}
                            </Badge>
                          )}
                        </p>
                        <p className="mt-0.5 text-sm text-body">{auditDescription(entry, t)}</p>
                        {entry.emergency && <EmergencyDetails info={entry.emergency} />}
                      </div>
                      <time dateTime={entry.at} className="shrink-0 text-xs text-slate">
                        {formatDateTime(entry.at, lang)}
                      </time>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </Card>
          {audit.data.meta && <Pagination meta={audit.data.meta} onPageChange={setPage} disabled={audit.isFetching} />}
        </>
      )}
    </>
  )
}
