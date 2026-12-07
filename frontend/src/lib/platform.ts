/**
 * True inside the patient Android app. The app (Capacitor) loads the live website, so it
 * updates itself on every deploy; Capacitor marks its WebView, and the site switches to app
 * mode: no landing page, a tile home for patients. VITE_APP=android forces it for local work.
 */
const capacitor = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
export const IS_APP = import.meta.env.VITE_APP === 'android' || capacitor?.isNativePlatform?.() === true
