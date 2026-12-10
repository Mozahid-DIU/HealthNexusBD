import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { ErrorState, LoadingBlock } from '@/components/ui/Feedback'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { PhoneCodeForm } from '@/features/auth/PhoneCodeForm'
import type { TranslationKey } from '@/i18n'
import type { TFunction } from 'i18next'
import { toast } from '@/stores/toast'
import { patientApi, patientKeys } from './api'
import type { Nominee } from './types'

const MAX_NOMINEES = 2
const msg = (key: TranslationKey) => ({ message: key })

/** Stored as these stable keys, so the relation reads right in either language. */
const RELATIONS = ['spouse', 'son', 'daughter', 'father', 'mother', 'brother', 'sister', 'other'] as const
type Relation = (typeof RELATIONS)[number]
const isRelation = (value: string): value is Relation => (RELATIONS as readonly string[]).includes(value)

/** A known relation in the reader's language; older free text exactly as it was typed. */
function relationLabel(relation: string, t: TFunction): string {
  return isRelation(relation) ? t(`patient.nominees.relations.${relation}`) : relation
}

const nomineeSchema = z.object({
  name: z.string().trim().min(2, msg('validation.required')).max(80, msg('validation.tooLong')),
  relation: z.string().trim().min(2, msg('validation.required')).max(40, msg('validation.tooLong')),
  phone: z.string().trim().regex(/^01\d{9}$/, msg('validation.phone')),
})
type NomineeValues = z.infer<typeof nomineeSchema>

/** The nominee waiting for their code, and the code itself when shown in demo mode. */
interface CodeTarget {
  nominee: Nominee
  devOtp?: string
}

/**
 * Up to two people the patient trusts, for an emergency in which the patient cannot
 * share the consent code. Each confirms their number with an SMS code first.
 */
export function NomineesCard() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  // Whose code form is open; the code sent to each nominee is remembered (demo mode
  // shows it), so reopening the form never costs another SMS.
  const [openFor, setOpenFor] = useState<string | null>(null)
  const [demoCodes, setDemoCodes] = useState<Record<string, string | undefined>>({})
  const [removing, setRemoving] = useState<Nominee | null>(null)
  const nominees = useQuery({ queryKey: patientKeys.nominees(), queryFn: () => patientApi.nominees(), select: (r) => r.data })
  const refresh = () => queryClient.invalidateQueries({ queryKey: patientKeys.nominees() })

  const remove = useMutation({
    mutationFn: (id: string) => patientApi.removeNominee(id),
    onSuccess: async (_res, id) => {
      if (openFor === id) setOpenFor(null)
      toast.success(t('patient.nominees.removedToast'))
      await refresh()
    },
    onSettled: () => setRemoving(null),
  })

  const list = nominees.data ?? []
  const full = list.length >= MAX_NOMINEES

  return (
    <Card as="section" aria-labelledby="nominees-heading">
      <CardHeader id="nominees-heading" title={t('patient.nominees.title')} />
      <p className="-mt-2 mb-4 text-sm text-slate">{t('patient.nominees.subtitle')}</p>

      {nominees.isPending ? (
        <LoadingBlock lines={2} />
      ) : nominees.isError ? (
        <ErrorState error={nominees.error} onRetry={() => void nominees.refetch()} />
      ) : (
        <div className="space-y-3">
          {list.length === 0 && !adding && (
            <p className="flex items-center gap-2 rounded-xl border border-dashed border-line px-4 py-4 text-sm text-slate">
              <Users aria-hidden className="h-4 w-4 shrink-0" />
              {t('patient.nominees.empty')}
            </p>
          )}

          {remove.isError && <FormError error={remove.error} />}

          <ul className="space-y-3">
            {list.map((n) => (
              <li key={n.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  {/* Phones: name and relation get the full first line; status and actions go below. */}
                  <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                    <p className="font-bold text-ink">
                      {n.name}{' '}
                      <span className="whitespace-nowrap text-sm font-normal text-slate">· {relationLabel(n.relation, t)}</span>
                    </p>
                    <p className="font-mono text-sm text-slate">{n.phone}</p>
                  </div>
                  {n.verifiedAt ? (
                    <Badge tone="success">
                      <ShieldCheck aria-hidden className="h-3 w-3" />
                      {t('patient.nominees.confirmed')}
                    </Badge>
                  ) : (
                    <>
                      <Badge tone="warning">{t('patient.nominees.waiting')}</Badge>
                      {openFor !== n.id && (
                        <Button size="sm" variant="outline" onClick={() => setOpenFor(n.id)}>
                          {t('patient.nominees.enterCode')}
                        </Button>
                      )}
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('patient.nominees.removeLabel', { name: n.name })}
                    disabled={remove.isPending}
                    onClick={() => setRemoving(n)}
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                    <span className="hidden sm:inline">{t('patient.nominees.remove')}</span>
                  </Button>
                </div>
                {openFor === n.id && !n.verifiedAt && (
                  <div className="mt-4 border-t border-line pt-4">
                    <PhoneCodeForm
                      compact
                      phone={n.phone}
                      devOtp={demoCodes[n.id]}
                      onVerify={async (code) => {
                        await patientApi.verifyNominee(n.id, code)
                        setOpenFor(null)
                        toast.success(t('patient.nominees.confirmedToast', { name: n.name }))
                        await refresh()
                      }}
                      onResend={async () => {
                        const sent = (await patientApi.resendNomineeCode(n.id)).data
                        setDemoCodes((codes) => ({ ...codes, [n.id]: sent.devOtp }))
                        return sent
                      }}
                      footer={
                        <button
                          type="button"
                          onClick={() => setOpenFor(null)}
                          className="font-semibold text-slate hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        >
                          {t('patient.nominees.cancel')}
                        </button>
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>

          {adding ? (
            <AddNomineeForm
              onCancel={() => setAdding(false)}
              onAdded={async (target) => {
                setAdding(false)
                setDemoCodes((codes) => ({ ...codes, [target.nominee.id]: target.devOtp }))
                setOpenFor(target.nominee.id)
                await refresh()
              }}
            />
          ) : full ? (
            <p className="text-xs text-slate">{t('patient.nominees.full')}</p>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <UserPlus aria-hidden className="h-4 w-4" />
              {t('patient.nominees.add')}
            </Button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        busy={remove.isPending}
        title={removing ? t('patient.nominees.removeTitle', { name: removing.name }) : ''}
        description={t('patient.nominees.removeBody')}
        confirmLabel={t('patient.nominees.remove')}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </Card>
  )
}

function AddNomineeForm({ onCancel, onAdded }: { onCancel: () => void; onAdded: (target: CodeTarget) => void }) {
  const { t } = useTranslation()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<NomineeValues>({ resolver: zodResolver(nomineeSchema) })
  const add = useMutation({
    mutationFn: (values: NomineeValues) => patientApi.addNominee(values),
    onSuccess: (res) => onAdded({ nominee: res.data.nominee, devOtp: res.data.devOtp }),
  })

  return (
    <form
      onSubmit={handleSubmit((v) => add.mutate(v))}
      noValidate
      aria-label={t('patient.nominees.add')}
      className="space-y-4 rounded-xl border border-brand/20 bg-brand/[0.03] p-4"
    >
      {add.isError && <FormError error={add.error} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('patient.nominees.name')} autoComplete="off" autoFocus error={errors.name?.message} {...register('name')} />
        <Select
          id="nominee-relation"
          label={t('patient.nominees.relation')}
          placeholder={t('patient.nominees.relationChoose')}
          options={RELATIONS.map((value) => ({ value, label: t(`patient.nominees.relations.${value}`) }))}
          defaultValue=""
          error={errors.relation?.message}
          {...register('relation')}
        />
        <div className="sm:col-span-2">
          <Input
            label={t('patient.nominees.phone')}
            placeholder="017XXXXXXXX"
            inputMode="tel"
            autoComplete="off"
            error={errors.phone?.message}
            {...register('phone')}
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={add.isPending}>
          {t('patient.nominees.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={add.isPending}>
          {add.isPending ? t('patient.nominees.sending') : t('patient.nominees.send')}
        </Button>
      </div>
    </form>
  )
}
