import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { useLanguage } from '@/i18n/useLanguage'
import { api } from '@/lib/api'
import { IS_APP } from '@/lib/platform'
import { toast } from '@/stores/toast'

const TOKEN_KEY = 'healthnexus-push-token'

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
 * v2 push notifications in the Android app, for a signed-in patient: asks once for
 * permission, registers this install, opens the right page when a notification is
 * tapped, and refreshes the inbox when one arrives while the app is open.
 */
export function PushRegistration() {
  const { t } = useTranslation()
  const lang = useLanguage()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!canPush()) return
    let cancelled = false
    const handles: PluginListenerHandle[] = []
    void (async () => {
      const { PushNotifications } = await import('@capacitor/push-notifications')
      await PushNotifications.createChannel({ id: 'updates', name: t('push.channelUpdates'), importance: 4 })
      await PushNotifications.createChannel({ id: 'emergency', name: t('push.channelEmergency'), importance: 5, vibration: true })
      handles.push(
        await PushNotifications.addListener('registration', ({ value }) => {
          saveToken(value)
          void api.put('/patient/push-token', { token: value, lang }).catch(() => undefined)
        }),
        await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
          const path: unknown = notification.data?.path
          if (typeof path === 'string' && path.startsWith('/patient')) navigate(path)
        }),
        await PushNotifications.addListener('pushNotificationReceived', (notification) => {
          if (notification.title) toast.info(notification.title)
          void queryClient.invalidateQueries({ queryKey: ['patient', 'notifications'] })
        }),
      )
      // Left the page while setting up: drop the listeners just added.
      if (cancelled) return handles.forEach((h) => void h.remove())
      let permission = await PushNotifications.checkPermissions()
      if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
        permission = await PushNotifications.requestPermissions()
      }
      if (permission.receive === 'granted' && !cancelled) await PushNotifications.register()
    })().catch(() => undefined)
    return () => {
      cancelled = true
      handles.forEach((h) => void h.remove())
    }
  }, [lang, navigate, queryClient, t])

  return null
}
