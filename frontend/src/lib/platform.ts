/**
 * True in the patient Android app build (VITE_APP=android, packaged with Capacitor): it
 * opens on sign-in instead of the website's landing page and uses a tile home for patients.
 */
export const IS_APP = import.meta.env.VITE_APP === 'android'
