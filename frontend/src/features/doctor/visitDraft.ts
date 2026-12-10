import { useCallback, useEffect, useRef } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { emptyVisit, isBlankMedication, type VisitValues } from './visitForm'
import { VISIT_DRAFT_PREFIX, clearAllVisitDrafts } from '@/lib/visitDraftStore'
import { useAuthStore } from '@/stores/auth'

/**
 * A half-written visit survives leaving the page, a reload and access running out: it
 * is kept in this browser tab only (sessionStorage, gone when the tab closes) and is
 * wiped on sign-out, since it holds patient details.
 */
const PREFIX = VISIT_DRAFT_PREFIX
const SAVE_DELAY_MS = 400

/** Per doctor and patient, so another account in the same tab never sees it. */
const keyFor = (patientId: string) => `${PREFIX}${useAuthStore.getState().user?.id ?? 'anon'}:${patientId}`

function isBlank(values: VisitValues): boolean {
  const { medications, ...rest } = values
  const textEmpty = Object.values(rest).every((v) => (Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim()))
  return textEmpty && medications.every(isBlankMedication)
}

export function readVisitDraft(patientId: string): VisitValues | null {
  try {
    const raw = sessionStorage.getItem(keyFor(patientId))
    if (!raw) return null
    return { ...emptyVisit(), ...(JSON.parse(raw) as Partial<VisitValues>) }
  } catch {
    return null
  }
}

export function clearVisitDraft(patientId: string): void {
  sessionStorage.removeItem(keyFor(patientId))
}

/** Sign-out: forget every patient's draft. */
export { clearAllVisitDrafts }

/**
 * Restore this patient's draft into the form, then keep saving changes to it. While the
 * form holds unsaved text, closing or reloading the tab asks first.
 *
 * Returns `discard`: forget the draft once the visit is saved. It also cancels a save still
 * waiting on the debounce, which would otherwise write the saved visit back as a draft.
 */
export function useVisitDraft(patientId: string, form: UseFormReturn<VisitValues>): { discard: () => void } {
  const { reset, watch } = form
  const restored = useRef(false)
  /** Set once the visit is saved: no "unsaved changes" warning for what is already saved. */
  const saved = useRef(false)
  /** The latest values not yet written, and the timer that will write them. */
  const pending = useRef<{ values: VisitValues; timer: number } | null>(null)

  useEffect(() => {
    if (restored.current) return
    restored.current = true
    const draft = readVisitDraft(patientId)
    if (draft) reset(draft, { keepDefaultValues: true })
  }, [patientId, reset])

  useEffect(() => {
    const write = (visit: VisitValues) => {
      // Signed out meanwhile (sign-out wipes drafts): never write one back.
      if (!useAuthStore.getState().user) return
      if (isBlank(visit)) clearVisitDraft(patientId)
      else sessionStorage.setItem(keyFor(patientId), JSON.stringify(visit))
    }
    const sub = watch((values) => {
      saved.current = false // typing again (e.g. a new visit) is unsaved work
      if (pending.current) window.clearTimeout(pending.current.timer)
      const visit = values as VisitValues
      const timer = window.setTimeout(() => {
        pending.current = null
        write(visit)
      }, SAVE_DELAY_MS)
      pending.current = { values: visit, timer }
    })
    return () => {
      sub.unsubscribe()
      // Leaving the page (or access ending) right after a keystroke must not lose it.
      const last = pending.current
      pending.current = null
      if (last) {
        window.clearTimeout(last.timer)
        write(last.values)
      }
    }
  }, [patientId, watch])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saved.current || isBlank(form.getValues())) return
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [form])

  const discard = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
    saved.current = true
    clearVisitDraft(patientId)
  }, [patientId])
  return { discard }
}
