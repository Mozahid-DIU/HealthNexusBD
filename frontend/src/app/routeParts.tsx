import { useEffect, type ComponentType } from 'react'
import type { RouteObject } from 'react-router-dom'
import type { Role } from '@/types/api'
import { useAuthStore } from '@/stores/auth'
import { RequireRole } from './guards'
import { ROLE_HOME } from './navigation'
import { loadArea } from '@/i18n'
import type { Area } from '@/i18n/locales/messages'

/**
 * Route pieces shared by the main site (routes.tsx) and the admin console
 * (adminRoutes.tsx), so both build their routes the same way.
 */

export const forgotPasswordPage = async () => ({
  Component: (await import('@/features/auth/ForgotPasswordPage')).ForgotPasswordPage,
})

export const dashboardLayout = async () => ({
  Component: (await import('@/components/layout/dashboard/DashboardLayout')).DashboardLayout,
})

/** A lazy page whose strings (an i18n area) load with it, so it never shows raw keys. */
export const areaPage =
  (area: Area) =>
  <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  async () => {
    const [module] = await Promise.all([load(), loadArea(area)])
    return { Component: module[name] }
  }

/** Start loading every page of a section (code and strings) without showing it. */
function prefetchPages(pages: RouteObject[]): void {
  for (const page of pages) {
    if (typeof page.lazy === 'function') void (page.lazy as () => Promise<unknown>)().catch(() => undefined)
    if (page.children) prefetchPages(page.children)
  }
}

/**
 * Once someone is in their dashboard, load the rest of their pages while the phone is
 * idle, so moving between pages only waits for data, never for code.
 */
function SectionPrefetch({ role, pages }: { role: Role; pages: RouteObject[] }) {
  const allowed = useAuthStore((s) => s.user?.role === role)
  useEffect(() => {
    if (!allowed || import.meta.env.MODE === 'test') return
    const run = () => prefetchPages(pages)
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run, { timeout: 4_000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(run, 1_500)
    return () => clearTimeout(id)
  }, [allowed, pages])
  return null
}

/** A role's pages under its own prefix, inside the dashboard, for that role only. */
export function roleSection(role: Role, pages: RouteObject[]): RouteObject {
  return {
    path: ROLE_HOME[role],
    element: (
      <>
        <RequireRole role={role} />
        <SectionPrefetch role={role} pages={pages} />
      </>
    ),
    children: [{ lazy: dashboardLayout, children: pages }],
  }
}
