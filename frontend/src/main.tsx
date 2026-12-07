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
