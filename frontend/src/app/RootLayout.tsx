import { Outlet, ScrollRestoration } from 'react-router-dom'
import { Spinner } from '@/components/ui/Feedback'
import { SlowServerHint } from '@/components/ui/SlowServerHint'
import { Toaster } from '@/components/ui/Toaster'
import { useNativeBack } from './useNativeBack'

/** Wraps every page: toasts, scroll restoration on navigation, and the phone's Back in the app. */
export function RootLayout() {
  useNativeBack()
  return (
    <>
      <Outlet />
      <Toaster />
      <ScrollRestoration />
    </>
  )
}

/** Full-page placeholder while a code-split page loads on first visit. */
export function RouteLoading() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface-soft px-6">
      <Spinner />
      <div className="w-full max-w-sm">
        <SlowServerHint active />
      </div>
    </div>
  )
}
