import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { BellRing } from 'lucide-react'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { Button } from '@/components/ui/Button'
import { useLanguage } from '@/i18n/useLanguage'
import { api } from '@/lib/api'
import { IS_APP } from '@/lib/platform'
import { toast } from '@/stores/toast'

const TOKEN_KEY = 'healthnexus-push-token'
/** When the patient last said "Not now"; the question waits a week after that. */
const NOT_NOW_KEY = 'healthnexus-push-not-now'
const NOT_NOW_FOR_MS = 7 * 24 * 60 * 60 * 1000

/** The token this install registered, so sign-out can remove it. */
export function savedPushToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function saveToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // Private storage off: sign-out simply cannot remove it; the server drops it when stale.
  }
}

function saidNotNowRecently(now: number = Date.now()): boolean {
  try {
    const at = Number(localStorage.getItem(NOT_NOW_KEY))
    return at > 0 && now - at < NOT_NOW_FOR_MS
  } catch {
    return false
  }
}

function rememberNotNow() {
  try {
    localStorage.setItem(NOT_NOW_KEY, String(Date.now()))
  } catch {
    // Private storage off: the card simply asks again next time.
  }
}

type PushPlugin = (typeof import('@capacitor/push-notifications'))['PushNotifications']

/**
 * Loads the plugin and hands it to `use`. Never resolve a promise with the plugin itself:
 * it is a proxy, and resolving calls its "then" as if it were a native method.
 */
let pluginModule: Promise<typeof import('@capacitor/push-notifications')> | null = null

async function withPlugin(use: (push: PushPlugin) => Promise<void>): Promise<void> {
  // One download, shared by the effects that ask for it at the same moment.
  pluginModule ??= import('@capacitor/push-notifications').catch((error: unknown) => {
    pluginModule = null // a failed download is tried again next time
    throw error
  })
  const { PushNotifications } = await pluginModule
  await use(PushNotifications)
}

/** Only in an APK built with Firebase; the website and older APKs skip all of this. */
export const canPush = () => IS_APP && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('PushNotifications')

/** Sign-out: stop this phone getting the account's notifications. Best-effort. */
export async function unregisterPush(): Promise<void> {
  const token = savedPushToken()
  if (!token) return
  try {
    await api.delete('/patient/push-token', { token })
  } catch {
    // Offline or already signed out: the next sign-in on this phone moves the token anyway.
  }
}

/**
 * v2 push notifications in the Android app, for a signed-in patient. A small card first
 * says what the notifications are for; the phone's permission prompt comes only after
 * "Allow" ("Not now" waits a week). Registers this install, opens the right page when a
 * notification is tapped, and refreshes the inbox when one arrives while the app is open.
 */
export function PushRegistration() {
  const { t } = useTranslation()
  const lang = useLanguage()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const titleId = useId()
  const [asking, setAsking] = useState(false)
  // Read by the listeners, which are set up once and outlive a language switch.
  const langRef = useRef(lang)
  const tokenRef = useRef<string | null>(null)

  // The language: notification channel names, and the language the server writes
  // notifications in (sent again for a token already registered).
  useEffect(() => {
    langRef.current = lang
    if (!canPush()) return
    void withPlugin(async (push) => {
      await push.createChannel({ id: 'updates', name: t('push.channelUpdates'), importance: 4 })
      await push.createChannel({ id: 'emergency', name: t('push.channelEmergency'), importance: 5, vibration: true })
    }).catch(() => undefined)
    const token = tokenRef.current
    if (token) void api.put('/patient/push-token', { token, lang }).catch(() => undefined)
  }, [lang, t])

  // The listeners, once; then register straight away if already allowed, or offer the card.
  useEffect(() => {
    if (!canPush()) return
    let cancelled = false
    const handles: PluginListenerHandle[] = []
    void withPlugin(async (push) => {
      handles.push(
        await push.addListener('registration', ({ value }) => {
          saveToken(value)
          tokenRef.current = value
          void api.put('/patient/push-token', { token: value, lang: langRef.current }).catch(() => undefined)
        }),
        await push.addListener('pushNotificationActionPerformed', ({ notification }) => {
          const path: unknown = notification.data?.path
          if (typeof path === 'string' && path.startsWith('/patient')) navigate(path)
        }),
        await push.addListener('pushNotificationReceived', (notification) => {
          if (notification.title) toast.info(notification.title)
          void queryClient.invalidateQueries({ queryKey: ['patient', 'notifications'] })
        }),
      )
      // Left the page while setting up: drop the listeners just added.
      if (cancelled) return handles.forEach((h) => void h.remove())
      const permission = await push.checkPermissions()
      if (cancelled) return
      if (permission.receive === 'granted') await push.register()
      else if ((permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') && !saidNotNowRecently()) {
        setAsking(true)
      }
    }).catch(() => undefined)
    return () => {
      cancelled = true
      handles.forEach((h) => void h.remove())
    }
  }, [navigate, queryClient])

  const allow = () => {
    setAsking(false)
    void withPlugin(async (push) => {
      const permission = await push.requestPermissions()
      if (permission.receive === 'granted') await push.register()
    }).catch(() => undefined)
  }

  const notNow = () => {
    rememberNotNow()
    setAsking(false)
  }

  if (!asking) return null

  return (
    <section
      aria-labelledby={titleId}
      className="fixed inset-x-3 bottom-4 z-86 mx-auto max-w-md rounded-2xl border border-line bg-white p-4 shadow-[0_18px_48px_-12px_rgba(15,27,45,0.35)] sm:bottom-6"
    >
      <div className="flex gap-3">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
          <BellRing className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-[15px] font-bold leading-snug text-ink">
            {t('push.askTitle')}
          </h2>
          <p className="mt-1 text-sm text-slate">{t('push.askBody')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={allow} className="min-h-11">
              {t('push.allow')}
            </Button>
            <Button size="sm" variant="ghost" onClick={notNow} className="min-h-11">
              {t('push.notNow')}
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
