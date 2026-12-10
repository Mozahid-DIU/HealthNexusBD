import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router-dom'
import type { Role } from '@/types/api'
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

/** A role's pages under its own prefix, inside the dashboard, for that role only. */
export function roleSection(role: Role, pages: RouteObject[]): RouteObject {
  return {
    path: ROLE_HOME[role],
    element: <RequireRole role={role} />,
    children: [{ lazy: dashboardLayout, children: pages }],
  }
}
