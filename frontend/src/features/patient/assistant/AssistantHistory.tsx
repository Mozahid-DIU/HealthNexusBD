import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, History, MessageSquareText, Paperclip, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { useLanguage } from '@/i18n/useLanguage'
import { formatNumber, formatRelative } from '@/lib/format'
import { useAssistantSession } from './AssistantSession'
import { searchChats, type SavedChat } from './chatHistory'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'

/** One saved chat: open it, or delete it (asks once, right there). */
function HistoryItem({ chat, current, onOpen, onDelete }: { chat: SavedChat; current: boolean; onOpen: () => void; onDelete: () => void }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const [confirming, setConfirming] = useState(false)
  const questions = chat.entries.filter((e) => e.role === 'user').length
  const shared = chat.entries.find((e) => e.attachment)?.attachment

  return (
    <li
      className={`group relative flex items-stretch gap-1 rounded-2xl border bg-white shadow-card transition ${
        current ? 'border-brand/50 ring-4 ring-brand/8' : 'border-line hover:border-brand/30'
      }`}
    >
      <button type="button" onClick={onOpen} className={`min-w-0 flex-1 rounded-2xl px-4 py-3 text-left ${FOCUS}`}>
        <span className="line-clamp-2 text-sm font-bold leading-snug text-ink group-hover:text-brand">{chat.title}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate">
          <span>{formatRelative(chat.updatedAt, lang)}</span>
          <span aria-hidden>·</span>
          <span>{t('patient.assistant.historyQuestions', { count: questions, n: formatNumber(questions, lang) })}</span>
          {current && (
            <span className="rounded-md bg-brand/10 px-1.5 py-0.5 text-[11px] font-bold text-brand">{t('patient.assistant.historyCurrent')}</span>
          )}
        </span>
        {shared && (
          <span className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-teal">
            <Paperclip aria-hidden className="h-3 w-3 shrink-0" />
            <span className="truncate">{shared.title}</span>
          </span>
        )}
      </button>
      <div className="flex shrink-0 items-center pr-2">
        {confirming ? (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={onDelete}
              className={`rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-700 ${FOCUS}`}
            >
              {t('patient.assistant.historyDeleteYes')}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={`rounded-lg px-2 py-1.5 text-xs font-semibold text-slate hover:bg-surface-soft ${FOCUS}`}
            >
              {t('patient.assistant.historyCancel')}
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={t('patient.assistant.historyDelete', { title: chat.title })}
            title={t('patient.assistant.historyDelete', { title: chat.title })}
            className={`flex h-9 w-9 items-center justify-center rounded-xl text-faint transition hover:bg-red-50 hover:text-red-600 ${FOCUS}`}
          >
            <Trash2 aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
    </li>
  )
}

/**
 * Earlier Health Assistant chats saved on this device: search them, open one to read it
 * or ask more, delete one or all. Shown in place of the conversation (page and panel).
 */
export function AssistantHistory({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  const { history, currentChatId, chat, openChat, removeChat, clearHistory, setShowingHistory } = useAssistantSession()
  const [query, setQuery] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)
  const found = searchChats(history, query)
  const gutter = compact ? 'px-4' : 'px-4 sm:px-6'

  return (
    <div className={`flex-1 overflow-y-auto overscroll-contain py-5 ${gutter}`}>
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowingHistory(false)}
            className={`inline-flex items-center gap-1.5 rounded-lg py-1 pr-2 text-sm font-semibold text-brand hover:underline ${FOCUS}`}
          >
            <ArrowLeft aria-hidden className="h-4 w-4" />
            {chat.entries.length ? t('patient.assistant.historyBack') : t('patient.assistant.historyBackNew')}
          </button>
          <h2 className="flex items-center gap-2 text-base font-black tracking-tight text-ink">
            <History aria-hidden className="h-4.5 w-4.5 text-brand" />
            {t('patient.assistant.history')}
          </h2>
        </div>

        <p className="mb-4 flex items-start gap-2 rounded-2xl bg-teal/8 px-3.5 py-2.5 text-xs leading-relaxed text-ink">
          <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
          {t('patient.assistant.historyNote')}
        </p>

        {history.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/8 text-brand">
              <MessageSquareText aria-hidden className="h-6 w-6" />
            </span>
            <p className="text-sm font-bold text-ink">{t('patient.assistant.historyEmpty')}</p>
            <p className="mt-1 max-w-xs text-sm text-slate">{t('patient.assistant.historyEmptyHint')}</p>
          </div>
        ) : (
          <>
            <label className="relative mb-3 block">
              <span className="sr-only">{t('patient.assistant.historySearch')}</span>
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('patient.assistant.historySearch')}
                className="w-full rounded-2xl border border-line bg-white py-2.5 pl-10 pr-3 text-sm text-body outline-none transition placeholder:text-faint focus:border-brand focus:ring-4 focus:ring-brand/10"
              />
            </label>

            {found.length === 0 ? (
              <p role="status" className="px-2 py-8 text-center text-sm text-slate">
                {t('patient.assistant.historyNoMatch', { query: query.trim() })}
              </p>
            ) : (
              <ul aria-label={t('patient.assistant.history')} className="space-y-2.5">
                {found.map((saved) => (
                  <HistoryItem
                    key={saved.id}
                    chat={saved}
                    current={saved.id === currentChatId && chat.entries.length > 0}
                    onOpen={() => openChat(saved.id)}
                    onDelete={() => removeChat(saved.id)}
                  />
                ))}
              </ul>
            )}

            <div className="mt-6 flex justify-center">
              {confirmAll ? (
                <span className="flex flex-wrap items-center justify-center gap-2 text-sm">
                  <span className="font-semibold text-ink">{t('patient.assistant.historyDeleteAllAsk')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      clearHistory()
                      setConfirmAll(false)
                    }}
                    className={`rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 ${FOCUS}`}
                  >
                    {t('patient.assistant.historyDeleteYes')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAll(false)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate hover:bg-surface-soft ${FOCUS}`}
                  >
                    {t('patient.assistant.historyCancel')}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAll(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:underline ${FOCUS}`}
                >
                  <Trash2 aria-hidden className="h-3.5 w-3.5" />
                  {t('patient.assistant.historyDeleteAll')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
