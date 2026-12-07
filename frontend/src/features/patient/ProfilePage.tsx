import { useEffect, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { ShieldCheck, ShieldAlert } from 'lucide-react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/layout/dashboard/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { ErrorState, LoadingBlock } from '@/components/ui/Feedback'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { authApi } from '@/features/auth/api'
import { nid as nidField } from '@/features/auth/schemas'
import { Badge } from '@/components/ui/Badge'
import { todayIso } from '@/lib/format'
import { ApiError } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/toast'
import { patientApi, patientKeys } from './api'
import { NomineesCard } from './NomineesCard'
import { FaceIdCard } from '@/features/face/FaceIdCard'
import { BLOOD_GROUPS, GENDERS, changedFields, profileSchema, toFormValues, type ProfileValues } from './profileForm'
import type { PatientProfileDetail } from './types'

interface ReadOnlyProps {
  label: string
  /** null shows "Not set" in a muted style. */
  value: string | null
  badge?: ReactNode
}

function ReadOnly({ label, value, badge }: ReadOnlyProps) {
  const { t } = useTranslation()
  return (
    <div>
      {/* Fixed height, so a badge beside one label does not push its box below its neighbour. */}
      <dt className="mb-1.5 flex h-5 items-center gap-2 text-[13px] font-semibold text-body">
        {label}
        {badge}
      </dt>
      <dd
        className={`break-all rounded-xl border border-line bg-surface-soft px-4 py-3 text-sm ${
          value ? 'font-mono text-ink' : 'text-slate'
        }`}
      >
        {value ?? t('patient.profile.notSet')}
      </dd>
    </div>
  )
}

const addNidSchema = z.object({ nid: nidField })
type AddNidValues = z.infer<typeof addNidSchema>

/** For an account made without an NID: add it once (the server stores it encrypted). */
function AddNid() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AddNidValues>({ resolver: zodResolver(addNidSchema) })

  const save = useMutation({
    mutationFn: (values: AddNidValues) => patientApi.addNid(values.nid),
    onSuccess: async () => {
      toast.success(t('patient.profile.nidSaved'))
      await queryClient.invalidateQueries({ queryKey: patientKeys.profile() })
    },
    // Saved meanwhile (another tab, say): re-read the profile so the form goes away.
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: patientKeys.profile() })
      }
    },
  })

  return (
    <form
      onSubmit={handleSubmit((v) => save.mutate(v))}
      noValidate
      aria-labelledby="add-nid-heading"
      className="mt-5 rounded-2xl border border-dashed border-brand/30 bg-brand/[0.03] p-4"
    >
      <h3 id="add-nid-heading" className="text-sm font-bold text-ink">
        {t('patient.profile.addNidTitle')}
      </h3>
      {save.isError && (
        <div className="mt-3">
          <FormError error={save.error} />
        </div>
      )}
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex-1">
          <Input
            label={t('patient.profile.addNidLabel')}
            inputMode="numeric"
            hint={t('patient.profile.addNidHint')}
            error={errors.nid?.message}
            {...register('nid')}
          />
        </div>
        {/* Lined up with the input box (label above it, 46px tall). */}
        <Button type="submit" className="sm:mt-[1.6rem] sm:h-[46px]" disabled={save.isPending}>
          {save.isPending ? t('patient.profile.savingNid') : t('patient.profile.saveNid')}
        </Button>
      </div>
    </form>
  )
}

function IdentityCard({ profile }: { profile: PatientProfileDetail }) {
  const { t } = useTranslation()
  const verified = Boolean(profile.phoneVerifiedAt)
  return (
    <Card as="section" aria-labelledby="identity-heading">
      <CardHeader id="identity-heading" title={t('patient.profile.identity')} />
      <dl className="grid gap-4 sm:grid-cols-2">
        <ReadOnly label={t('patient.profile.uhid')} value={profile.uhid} />
        {profile.nid && <ReadOnly label={t('patient.profile.nid')} value={profile.nid} />}
        <ReadOnly
          label={t('patient.profile.phone')}
          value={profile.phone}
          badge={
            <Badge tone={verified ? 'success' : 'warning'}>
              {verified ? <ShieldCheck aria-hidden className="h-3 w-3" /> : <ShieldAlert aria-hidden className="h-3 w-3" />}
              {verified ? t('patient.profile.phoneVerified') : t('patient.profile.phoneNotVerified')}
            </Badge>
          }
        />
        <ReadOnly label={t('patient.profile.email')} value={profile.email} />
      </dl>
      {!profile.nid && <AddNid />}
    </Card>
  )
}

function ProfileForm({ profile }: { profile: PatientProfileDetail }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const setUser = useAuthStore((s) => s.setUser)
  const today = todayIso()

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileValues>({ resolver: zodResolver(profileSchema), defaultValues: toFormValues(profile) })

  // When fresh data arrives (after saving), show it as the new baseline.
  useEffect(() => {
    reset(toFormValues(profile))
  }, [profile, reset])

  const save = useMutation({
    mutationFn: async (values: ProfileValues) => {
      const changes = changedFields(profile, values)
      if (Object.keys(changes).length === 0) return false
      await patientApi.updateProfile(changes)
      return true
    },
    onSuccess: async (saved) => {
      if (!saved) {
        // e.g. a cleared date or select: the API has no "unset", so show the saved value again.
        reset(toFormValues(profile))
        toast.info(t('patient.profile.noChanges'))
        return
      }
      toast.success(t('patient.profile.saved'))
      await queryClient.invalidateQueries({ queryKey: patientKeys.profile() })
      // Name and blood group also show in the sidebar and the ID card.
      try {
        setUser((await authApi.me()).data)
      } catch {
        // Not critical: the next /auth/me refresh will catch up.
      }
    },
  })

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
      <Card as="section" aria-labelledby="health-heading">
        <CardHeader id="health-heading" title={t('patient.profile.health')} />
        {save.isError && (
          <div className="mb-4">
            <FormError error={save.error} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Input label={t('patient.profile.fullName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
          </div>
          <Input
            label={t('patient.profile.dateOfBirth')}
            type="date"
            max={today}
            error={errors.dateOfBirth?.message}
            {...register('dateOfBirth')}
          />
          <Select
            label={t('patient.profile.gender')}
            placeholder={profile.gender ? undefined : t('patient.profile.notSet')}
            options={GENDERS.map((g) => ({ value: g, label: t(`clinical.${g}`) }))}
            error={errors.gender?.message}
            {...register('gender')}
          />
          <Select
            label={t('patient.profile.bloodGroup')}
            placeholder={profile.bloodGroup ? undefined : t('patient.profile.notSet')}
            options={BLOOD_GROUPS.map((b) => ({ value: b, label: b }))}
            error={errors.bloodGroup?.message}
            {...register('bloodGroup')}
          />
          <div className="sm:col-span-2">
            <Input
              label={t('patient.profile.allergies')}
              hint={t('patient.profile.allergiesHint')}
              error={errors.allergies?.message}
              {...register('allergies')}
            />
          </div>
          <div className="sm:col-span-2">
            <Input
              label={t('patient.profile.chronic')}
              hint={t('patient.profile.chronicHint')}
              error={errors.chronicDiseases?.message}
              {...register('chronicDiseases')}
            />
          </div>
        </div>
        <div className="mt-6 flex justify-end">
          <Button type="submit" disabled={save.isPending || !isDirty}>
            {save.isPending ? t('patient.profile.saving') : t('patient.profile.save')}
          </Button>
        </div>
      </Card>
    </form>
  )
}

export function ProfilePage() {
  const { t } = useTranslation()
  const profile = useQuery({
    queryKey: patientKeys.profile(),
    queryFn: () => patientApi.profile(),
    select: (res) => res.data,
  })

  return (
    <>
      <PageHeader title={t('patient.profile.title')} description={t('patient.profile.subtitle')} />
      {profile.isPending ? (
        <Card>
          <LoadingBlock lines={6} />
        </Card>
      ) : profile.isError ? (
        <Card>
          <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
        </Card>
      ) : (
        <div className="space-y-6">
          <IdentityCard profile={profile.data} />
          <NomineesCard />
          <FaceIdCard enrolled={Boolean(profile.data.faceEnrolled)} />
          <ProfileForm profile={profile.data} />
        </div>
      )}
    </>
  )
}
