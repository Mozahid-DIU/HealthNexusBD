/**
 * The two websites. The admin console is its own deploy (the admin/ folder at the repo
 * root), so links between them are full URLs. Override with VITE_SITE_URL/VITE_ADMIN_URL.
 */
const trim = (url: string): string => url.replace(/\/+$/, '')

export const SITE_URL = trim(
  import.meta.env.VITE_SITE_URL || (import.meta.env.DEV ? 'http://localhost:5173' : 'https://healthnexus-bd.vercel.app'),
)

export const ADMIN_URL = trim(
  import.meta.env.VITE_ADMIN_URL ||
    (import.meta.env.DEV ? 'http://localhost:5174' : 'https://healthnexus-bd-admin.vercel.app'),
)

/** Leave this site for a full URL (the other site). One place, so tests can stub it. */
export function leaveTo(url: string, { replace = false } = {}): void {
  if (replace) window.location.replace(url)
  else window.location.assign(url)
}

/** The admin console's sign-in page. */
export const ADMIN_LOGIN_URL = `${ADMIN_URL}/admin/login`
