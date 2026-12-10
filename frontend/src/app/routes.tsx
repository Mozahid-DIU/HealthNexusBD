import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { GuestOnly, RoleHomeRedirect } from './guards'
import { NotFoundPage, RouteError } from './ErrorPages'
import { RootLayout, RouteLoading } from './RootLayout'
import { areaPage, forgotPasswordPage, roleSection } from './routeParts'
import { loadArea } from '@/i18n'
import { IS_APP } from '@/lib/platform'
import { ADMIN_URL, leaveTo } from '@/lib/sites'

/**
 * Code-split routes: the landing page never downloads form, validation or dashboard
 * code. The router waits for a chunk before switching pages, so there is no flicker.
 */
const landingPage = async () => {
  const [module] = await Promise.all([import('@/features/landing/LandingPage'), loadArea('landing')])
  return { Component: module.LandingPage }
}
const loginPage = async () => ({ Component: (await import('@/features/auth/LoginPage')).LoginPage })
const registerPage = async () => ({ Component: (await import('@/features/auth/RegisterPage')).RegisterPage })
const patientPage = areaPage('patient')
const doctorPage = areaPage('doctor')
const labPage = areaPage('lab')

/** Sends an old /admin link to the same page on the admin console. */
function AdminMoved() {
  const { pathname, search } = useLocation()
  useEffect(() => {
    leaveTo(`${ADMIN_URL}${pathname}${search}`, { replace: true })
  }, [pathname, search])
  return <RouteLoading />
}

/** Lab pages, relative to /lab, behind the "pending verification" gate. */
const LAB_PAGES: RouteObject[] = [
  {
    lazy: labPage(() => import('@/features/lab/LabGate'), 'LabGate'),
    children: [
      { index: true, lazy: labPage(() => import('@/features/lab/LabHome'), 'LabHome') },
      { path: 'upload', lazy: labPage(() => import('@/features/lab/UploadReportPage'), 'UploadReportPage') },
      { path: 'uploads', lazy: labPage(() => import('@/features/lab/UploadsPage'), 'UploadsPage') },
    ],
  },
]

/** Doctor pages, relative to /doctor, all behind the "pending verification" gate. */
const DOCTOR_PAGES: RouteObject[] = [
  {
    lazy: doctorPage(() => import('@/features/doctor/DoctorGate'), 'DoctorGate'),
    children: [
      { index: true, lazy: doctorPage(() => import('@/features/doctor/DoctorHome'), 'DoctorHome') },
      { path: 'find', lazy: doctorPage(() => import('@/features/doctor/FindPatientPage'), 'FindPatientPage') },
      { path: 'patients', lazy: doctorPage(() => import('@/features/doctor/MyPatientsPage'), 'MyPatientsPage') },
      { path: 'patients/:patientId', lazy: doctorPage(() => import('@/features/doctor/PatientChartPage'), 'PatientChartPage') },
      { path: 'patients/:patientId/ask', lazy: doctorPage(() => import('@/features/doctor/ask/AskChartPage'), 'AskChartPage') },
    ],
  },
]

/** Patient pages, relative to /patient. */
const PATIENT_PAGES: RouteObject[] = [
  IS_APP
    ? { index: true, lazy: patientPage(() => import('@/features/patient/PatientAppHome'), 'PatientAppHome') }
    : { index: true, lazy: patientPage(() => import('@/features/patient/PatientHome'), 'PatientHome') },
  { path: 'records', lazy: patientPage(() => import('@/features/patient/RecordsPage'), 'RecordsPage') },
  { path: 'records/:recordId', lazy: patientPage(() => import('@/features/patient/RecordDetailPage'), 'RecordDetailPage') },
  { path: 'lab-reports', lazy: patientPage(() => import('@/features/patient/LabReportsPage'), 'LabReportsPage') },
  { path: 'assistant', lazy: patientPage(() => import('@/features/patient/assistant/AssistantPage'), 'AssistantPage') },
  { path: 'consent', lazy: patientPage(() => import('@/features/patient/ConsentPage'), 'ConsentPage') },
  { path: 'notifications', lazy: patientPage(() => import('@/features/patient/NotificationsPage'), 'NotificationsPage') },
  { path: 'audit', lazy: patientPage(() => import('@/features/patient/AuditPage'), 'AuditPage') },
  { path: 'profile', lazy: patientPage(() => import('@/features/patient/ProfilePage'), 'ProfilePage') },
]

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    // Shown only on a first visit straight to a code-split page, while its chunk loads.
    hydrateFallbackElement: <RouteLoading />,
    children: [
      // The app has no landing page: it opens on sign-in (or the user's home).
      IS_APP ? { path: '/', element: <Navigate to="/app" replace /> } : { path: '/', lazy: landingPage },
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', lazy: loginPage },
          { path: '/register', lazy: registerPage },
        ],
      },
      // Reachable while signed in too (e.g. resetting from a second device).
      { path: '/forgot-password', lazy: forgotPasswordPage },
      roleSection('patient', PATIENT_PAGES),
      roleSection('doctor', DOCTOR_PAGES),
      roleSection('lab', LAB_PAGES),
      // The admin console is a separate site: old /admin links go there.
      { path: '/admin/*', element: <AdminMoved /> },
      { path: '/app', element: <RoleHomeRedirect /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
