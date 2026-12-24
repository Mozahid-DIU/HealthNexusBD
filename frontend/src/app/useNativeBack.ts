import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { closeTopSurface } from '@/lib/backStack'
import { IS_APP } from '@/lib/platform'
import { useAuthStore } from '@/stores/auth'
import { ROLE_HOME } from './navigation'

/** Where Back leaves the app instead of going further back (a home or the sign-in page). */
const EXIT_PATHS = new Set(['/', '/login', '/register', ...Object.values(ROLE_HOME)])

export type BackAction = { kind: 'closed' } | { kind: 'back' } | { kind: 'go'; to: string } | { kind: 'leave' }

/**
 * What the phone's Back does (the button, or a swipe in from the screen edge): close an open
 * menu, sheet or dialog first; otherwise the previous page, like the header's back arrow;
 * a page opened straight from a notification goes to the home page; on a home page the
 * app steps aside, as other apps do. (Without this, Back on the home page did nothing.)
 */
export function backAction(path: string, hasPrevious: boolean, home: string | null): BackAction {
  if (closeTopSurface()) return { kind: 'closed' }
  const page = path.replace(/\/+$/, '') || '/'
  if (EXIT_PATHS.has(page)) return { kind: 'leave' }
  if (hasPrevious) return { kind: 'back' }
  return home ? { kind: 'go', to: home } : { kind: 'leave' }
}

/** In the Android app, handle the phone's Back as described in backAction. */
export function useNativeBack(): void {
  const location = useLocation()
  const navigate = useNavigate()
  const pathRef = useRef(location.pathname)
  pathRef.current = location.pathname
  // The first page of this visit has the key "default": nothing in the app to go back to.
  const hasPreviousRef = useRef(false)
  hasPreviousRef.current = location.key !== 'default'

  useEffect(() => {
    if (!IS_APP || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('App')) return
    let stopped = false
    let remove: (() => Promise<void>) | undefined
    void import('@capacitor/app').then(async ({ App }) => {
      const handle = await App.addListener('backButton', () => {
        const role = useAuthStore.getState().user?.role
        const action = backAction(pathRef.current, hasPreviousRef.current, role ? ROLE_HOME[role] : null)
        if (action.kind === 'back') navigate(-1)
        else if (action.kind === 'go') navigate(action.to)
        else if (action.kind === 'leave') void App.minimizeApp()
      })
      if (stopped) void handle.remove()
      else remove = handle.remove
    })
    return () => {
      stopped = true
      void remove?.()
    }
  }, [navigate])
}
