import { ASSISTANT_HISTORY_PREFIX } from '@/lib/assistantHistoryStore'
import type { ChatAttachment } from '../types'
import type { ChatEntry } from './useAssistantChat'

/**
 * Saved Health Assistant chats: on this device only, per account, so a patient can look
 * an earlier answer up again. Never sent to our server; "Log out" deletes them.
 */
export interface SavedChat {
  id: string
  /** The first question, shortened. */
  title: string
  /** When the last message was added (ms). */
  updatedAt: number
  entries: ChatEntry[]
}

export const MAX_SAVED_CHATS = 30
const MAX_AGE_MS = 90 * 24 * 60 * 60_000
/** A very long chat keeps its newest messages. */
const MAX_SAVED_ENTRIES = 80
const TITLE_CHARS = 80

export const historyKey = (userId: string) => `${ASSISTANT_HISTORY_PREFIX}${userId}`
const keyFor = historyKey

export function chatTitle(entries: ChatEntry[]): string {
  const first = entries.find((e) => e.role === 'user')?.text.replace(/\s+/g, ' ').trim() ?? ''
  return first.length > TITLE_CHARS ? `${first.slice(0, TITLE_CHARS - 1).trimEnd()}…` : first
}

const isString = (v: unknown): v is string => typeof v === 'string'

function readAttachment(v: unknown): ChatAttachment | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  if ((a.kind !== 'record' && a.kind !== 'labReport') || !isString(a.id) || !isString(a.title)) return null
  return { kind: a.kind, id: a.id, title: a.title }
}

/** Storage can hold anything (an old version, another app, a hand edit): keep only sound entries. */
function readEntry(v: unknown): ChatEntry | null {
  if (!v || typeof v !== 'object') return null
  const e = v as Record<string, unknown>
  if ((e.role !== 'user' && e.role !== 'model') || !isString(e.id) || !isString(e.text)) return null
  return {
    id: e.id,
    role: e.role,
    text: e.text,
    attachment: readAttachment(e.attachment),
    ...(e.emergency === true ? { emergency: true } : {}),
    ...(e.medicineCaution === true ? { medicineCaution: true } : {}),
    ...(isString(e.sig) ? { sig: e.sig } : {}),
    ...(e.failed === true ? { failed: true } : {}),
  }
}

function readChat(v: unknown): SavedChat | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Record<string, unknown>
  if (!isString(c.id) || typeof c.updatedAt !== 'number' || !Array.isArray(c.entries)) return null
  const entries = c.entries.map(readEntry).filter((e): e is ChatEntry => e !== null)
  if (!entries.length) return null
  return { id: c.id, title: isString(c.title) && c.title ? c.title : chatTitle(entries), updatedAt: c.updatedAt, entries }
}

/**
 * This account's saved chats, newest first. Old and broken ones are dropped, and deleted
 * from the device too, so health text never outlives the 90 days.
 */
export function loadChats(userId: string, now = Date.now()): SavedChat[] {
  let parsed: unknown
  try {
    const raw = localStorage.getItem(keyFor(userId))
    if (!raw) return []
    parsed = JSON.parse(raw)
  } catch {
    clearChats(userId)
    return []
  }
  if (!Array.isArray(parsed)) {
    clearChats(userId)
    return []
  }
  const chats = parsed
    .map(readChat)
    .filter((c): c is SavedChat => c !== null && now - c.updatedAt < MAX_AGE_MS)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SAVED_CHATS)
  if (chats.length !== parsed.length) store(userId, chats)
  return chats
}

/** Write the list; when the device is out of room, the oldest chats go first. */
function store(userId: string, chats: SavedChat[]): SavedChat[] {
  let kept = chats
  while (kept.length) {
    try {
      localStorage.setItem(keyFor(userId), JSON.stringify(kept))
      return kept
    } catch {
      kept = kept.slice(0, -1)
    }
  }
  try {
    localStorage.removeItem(keyFor(userId))
  } catch {
    // Storage unavailable: nothing to remove.
  }
  return []
}

/** Add or update one chat (it becomes the newest). Returns the list as saved. */
export function saveChat(userId: string, id: string, entries: ChatEntry[], now = Date.now()): SavedChat[] {
  const others = loadChats(userId, now).filter((c) => c.id !== id)
  if (!entries.length) return store(userId, others)
  const chat: SavedChat = { id, title: chatTitle(entries), updatedAt: now, entries: entries.slice(-MAX_SAVED_ENTRIES) }
  return store(userId, [chat, ...others].slice(0, MAX_SAVED_CHATS))
}

export function deleteChat(userId: string, id: string): SavedChat[] {
  return store(userId, loadChats(userId).filter((c) => c.id !== id))
}

export function clearChats(userId: string): void {
  try {
    localStorage.removeItem(keyFor(userId))
  } catch {
    // Storage unavailable: nothing was saved.
  }
}

/** Chats whose questions or answers contain every word typed (any case). */
export function searchChats(chats: SavedChat[], query: string): SavedChat[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return chats
  return chats.filter((c) => {
    const text = c.entries.map((e) => `${e.text} ${e.attachment?.title ?? ''}`).join(' ').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}
