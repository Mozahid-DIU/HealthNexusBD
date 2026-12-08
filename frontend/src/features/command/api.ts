import { api } from '@/lib/api'
import type { Language } from '@/i18n'

export interface ChoiceOption {
  label: string
  detail: string
  to: string
}

/** What the command bar does next; every address comes from the server's own lists. */
export type CommandResult =
  | { kind: 'go'; to: string; reply: string; question?: string }
  | { kind: 'choose'; reply: string; options: ChoiceOption[]; question?: string }
  | { kind: 'say'; reply: string }

export interface CommandTurn {
  role: 'user' | 'model'
  text: string
}

export interface CommandRequest {
  text: string
  lang: Language
  patientId?: string
  history: CommandTurn[]
}

export const commandApi = {
  run: (body: CommandRequest) => api.post<CommandResult>('/command', body),
}

/** A question handed to the assistant or "Ask the chart", carried in the navigation state. */
export interface HandedQuestion {
  handedQuestion?: string
}
