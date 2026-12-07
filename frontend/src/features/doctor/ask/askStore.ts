import { create } from 'zustand'
import { useAuthStore } from '@/stores/auth'
import type { ChartAnswer } from '../types'

export interface AskEntry {
  id: string
  question: string
  result: ChartAnswer | null
  error: unknown
}

interface AskState {
  /** Questions and answers per patient, oldest first. In memory only: never saved. */
  byPatient: Record<string, AskEntry[]>
  add: (patientId: string, entry: AskEntry) => void
  update: (patientId: string, id: string, change: Partial<AskEntry>) => void
  clear: (patientId: string) => void
}

/**
 * "Ask the chart" conversations, kept while the doctor moves between the chart and the
 * chat page, and wiped on sign-out (clinical answers never outlive the session).
 */
export const useAskStore = create<AskState>((set) => ({
  byPatient: {},
  add: (patientId, entry) =>
    set((s) => ({ byPatient: { ...s.byPatient, [patientId]: [...(s.byPatient[patientId] ?? []), entry] } })),
  update: (patientId, id, change) =>
    set((s) => ({
      byPatient: { ...s.byPatient, [patientId]: (s.byPatient[patientId] ?? []).map((e) => (e.id === id ? { ...e, ...change } : e)) },
    })),
  clear: (patientId) => set((s) => ({ byPatient: { ...s.byPatient, [patientId]: [] } })),
}))

// Sign-out, or a different account signing in on this browser, wipes every conversation.
useAuthStore.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id || (previous.accessToken && !state.accessToken)) useAskStore.setState({ byPatient: {} })
})
