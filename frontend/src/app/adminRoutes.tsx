import { Navigate } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { GuestOnly, RequireRole } from './guards'
import { NotFoundPage, RouteError } from './ErrorPages'
import { RootLayout, RouteLoading } from './RootLayout'
import { areaPage, forgotPasswordPage, roleSection } from './routeParts'

/**
 * Routes of the admin console: a separate site (admin/ at the repo root) that the main
 * site never bundles. Pages keep their /admin paths, so links and tests are unchanged.
 */
const adminPage = areaPage('admin')

/** Admin console pages, relative to /admin. */
const ADMIN_PAGES: RouteObject[] = [
  { index: true, lazy: adminPage(() => import('@/features/admin/AdminHome'), 'AdminHome') },
  { path: 'verifications', lazy: adminPage(() => import('@/features/admin/VerificationsPage'), 'VerificationsPage') },
  { path: 'users', lazy: adminPage(() => import('@/features/admin/UsersPage'), 'UsersPage') },
  { path: 'audit', lazy: adminPage(() => import('@/features/admin/AuditLogPage'), 'AuditLogPage') },
  { path: 'emergency', lazy: adminPage(() => import('@/features/admin/EmergencyPage'), 'EmergencyPage') },
]

export const adminRoutes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <RouteLoading />,
    children: [
      { path: '/', element: <Navigate to="/admin" replace /> },
      {
        element: <GuestOnly />,
        children: [{ path: '/admin/login', lazy: adminPage(() => import('@/features/admin/AdminLoginPage'), 'AdminLoginPage') }],
      },
      // Shared pages link to /login (e.g. "back to sign in" after a reset).
      { path: '/login', element: <Navigate to="/admin/login" replace /> },
      { path: '/forgot-password', lazy: forgotPasswordPage },
      roleSection('admin', ADMIN_PAGES),
      // An unknown console page: signed-out visitors go to the sign-in, admins see the 404.
      { path: '/admin/*', element: <RequireRole role="admin" />, children: [{ path: '*', element: <NotFoundPage /> }] },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
