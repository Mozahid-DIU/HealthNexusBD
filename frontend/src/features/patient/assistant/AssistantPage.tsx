import { useTranslation } from 'react-i18next'
import { History, Plus } from 'lucide-react'
import { PageHeader } from '@/components/layout/dashboard/PageHeader'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { AssistantConversation } from './AssistantConversation'
import { useAssistantSession } from './AssistantSession'
import { useHandedQuestion } from '@/features/command/useHandedQuestion'
import { useHandedAttachment } from './ExplainLink'

/** The patient's Health Assistant: plain-language answers about their health and records. */
export function AssistantPage() {
  const { t } = useTranslation()
  const { chat, consented, newChat, setDraft, setAttachment, history, showingHistory, setShowingHistory } = useAssistantSession()
  // From the command bar: asked at once, or left in the box until they agree to the terms.
  useHandedQuestion((question) => (consented ? chat.send(question) : setDraft(question)))
  // From "Explain in simple words" on a visit or lab report: the same, with it attached.
  useHandedAttachment((attachment) => {
    const question = t('patient.assistant.explainThis')
    if (consented) return chat.send(question, attachment)
    setAttachment(attachment)
    setDraft(question)
  })

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            {t('patient.assistant.title')}
            <Badge tone="brand">{t('patient.assistant.aiBadge')}</Badge>
          </span>
        }
        description={t('patient.assistant.subtitle')}
        actions={
          consented ? (
            <div className="flex flex-wrap items-center gap-2">
              {history.length > 0 && !showingHistory && (
                <Button variant="outline" size="sm" onClick={() => setShowingHistory(true)}>
                  <History aria-hidden className="h-4 w-4" />
                  {t('patient.assistant.history')}
                </Button>
              )}
              {(chat.entries.length > 0 || showingHistory) && (
                <Button variant="outline" size="sm" onClick={newChat}>
                  <Plus aria-hidden className="h-4 w-4" />
                  {t('patient.assistant.newChat')}
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* The agreement flows with the page, so its checkbox and Start button are always
          reachable; the chat gets its fixed, inner-scrolling height once agreed to. */}
      <section
        aria-label={t('patient.assistant.title')}
        className={`flex flex-col overflow-hidden rounded-3xl border border-line bg-linear-to-b from-white via-white to-surface-soft shadow-card ${
          consented ? 'h-[calc(100dvh-14rem)] min-h-135' : ''
        }`}
      >
        <AssistantConversation />
      </section>
    </>
  )
}
