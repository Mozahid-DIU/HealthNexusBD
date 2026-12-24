import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChatAttachment } from '../types'
import { useAssistantChat } from './useAssistantChat'
import { useBackHandler } from '@/lib/useBackHandler'
import { clearChats, deleteChat, historyKey, loadChats, saveChat, type SavedChat } from './chatHistory'

// v2: the assistant also reads the medicines your doctors prescribed. v3: chats are kept on
// this device for History. Each change of terms asks everyone again.
const consentKey = (userId: string) => `healthnexus-assistant-consent:v3:${userId}`

/** Remembered per account on this device (a convenience; the server also requires it). */
function readConsent(userId: string): boolean {
  try {
    return localStorage.getItem(consentKey(userId)) === 'yes'
  } catch {
    return false
  }
}

function saveConsent(userId: string) {
  try {
    localStorage.setItem(consentKey(userId), 'yes')
  } catch {
    // Private mode: they will simply be asked again next time.
  }
}

export interface AssistantSession {
  chat: ReturnType<typeof useAssistantChat>
  consented: boolean
  accept: () => void
  draft: string
  setDraft: (draft: string) => void
  attachment: ChatAttachment | null
  setAttachment: (attachment: ChatAttachment | null) => void
  /** Start a fresh conversation (the current one stays in History). */
  newChat: () => void
  /** Saved chats on this device, newest first. */
  history: SavedChat[]
  /** The saved chat now on screen, if any. */
  currentChatId: string
  /** Showing the History list instead of the conversation. */
  showingHistory: boolean
  setShowingHistory: (showing: boolean) => void
  openChat: (id: string) => void
  removeChat: (id: string) => void
  clearHistory: () => void
}

const SessionContext = createContext<AssistantSession | null>(null)

const newChatId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/**
 * One conversation for the whole patient dashboard, so the corner panel and the full
 * page show the same chat and it survives moving between pages. Every chat is also saved
 * on this device (never our server) for History; "Log out" deletes them.
 */
export function AssistantSessionProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const chat = useAssistantChat()
  const [consented, setConsented] = useState(() => readConsent(userId))
  const [draft, setDraft] = useState('')
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null)
  const [history, setHistory] = useState<SavedChat[]>(() => loadChats(userId))
  const [currentChatId, setCurrentChatId] = useState(newChatId)
  const [showingHistory, setShowingHistory] = useState(false)
  const { reset, load, entries, pending } = chat

  // The phone's Back leaves History for the chat, as the "Back to the chat" link does.
  useBackHandler(showingHistory, () => setShowingHistory(false))

  // A question sent from anywhere (command bar, "Explain" links) brings the chat back into view.
  useEffect(() => {
    if (pending) setShowingHistory(false)
  }, [pending])

  // Save the chat on screen whenever a message is added. A chat only opened from History
  // is not re-saved (that would move it to the top without anything new).
  const savedLength = useRef(0)
  useEffect(() => {
    if (entries.length === savedLength.current) return
    savedLength.current = entries.length
    if (entries.length) setHistory(saveChat(userId, currentChatId, entries))
  }, [entries, userId, currentChatId])

  const accept = useCallback(() => {
    saveConsent(userId)
    setConsented(true)
  }, [userId])

  /** An empty conversation under a new id, wherever they are (the chat or History). */
  const startFresh = useCallback(() => {
    reset()
    savedLength.current = 0
    setCurrentChatId(newChatId())
  }, [reset])

  const newChat = useCallback(() => {
    startFresh()
    setDraft('')
    setAttachment(null)
    setShowingHistory(false)
  }, [startFresh])

  // Another tab deleted chats: show that here too, and never save a deleted chat back.
  const currentIdRef = useRef(currentChatId)
  currentIdRef.current = currentChatId
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== historyKey(userId)) return
      const list = loadChats(userId)
      setHistory(list)
      if (savedLength.current > 0 && !list.some((c) => c.id === currentIdRef.current)) startFresh()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [startFresh, userId])

  const openChat = useCallback(
    (id: string) => {
      // The chat already on screen (maybe still waiting for its answer): just go back to it.
      if (id === currentIdRef.current && entries.length) return setShowingHistory(false)
      const saved = loadChats(userId).find((c) => c.id === id)
      if (!saved) return
      load(saved.entries)
      savedLength.current = saved.entries.length
      setCurrentChatId(id)
      setDraft('')
      setAttachment(null)
      setShowingHistory(false)
    },
    [entries.length, load, userId],
  )

  const removeChat = useCallback(
    (id: string) => {
      setHistory(deleteChat(userId, id))
      // Deleting the open chat empties it, but they stay in History to tidy up more.
      if (id === currentIdRef.current) startFresh()
    },
    [startFresh, userId],
  )

  const clearHistory = useCallback(() => {
    clearChats(userId)
    setHistory([])
    newChat()
  }, [newChat, userId])

  const value = useMemo(
    () => ({
      chat,
      consented,
      accept,
      draft,
      setDraft,
      attachment,
      setAttachment,
      newChat,
      history,
      currentChatId,
      showingHistory,
      setShowingHistory,
      openChat,
      removeChat,
      clearHistory,
    }),
    [chat, consented, accept, draft, attachment, newChat, history, currentChatId, showingHistory, openChat, removeChat, clearHistory],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useAssistantSession(): AssistantSession {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useAssistantSession needs an AssistantSessionProvider (the patient dashboard has one).')
  return session
}
