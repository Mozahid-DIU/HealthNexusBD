import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { router } from '@/app/router'
import { queryClient } from '@/lib/queryClient'
import '@/i18n'
import '@/styles/global.css'
import { IS_APP } from '@/lib/platform'
import { AppSplash } from '@/features/app/AppSplash'

// Installable website (PWA). The Android app ships its files inside the APK, so it needs none.
if (!IS_APP && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {IS_APP ? (
        <AppSplash>
          <RouterProvider router={router} />
        </AppSplash>
      ) : (
        <RouterProvider router={router} />
      )}
    </QueryClientProvider>
  </StrictMode>,
)
