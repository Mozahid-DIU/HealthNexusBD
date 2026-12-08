import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The patient Android app: Capacitor around the live website, which turns to app mode
 * inside it (no landing page, a tile home for patients). The android/ project is
 * generated in CI (.github/workflows/android-app.yml), not kept in git.
 */
const config: CapacitorConfig = {
  appId: 'bd.healthnexus.app',
  appName: 'HealthNexus BD',
  webDir: 'dist',
  backgroundColor: '#ffffff',
  // The app shows the live website, so every deploy reaches installed apps at once:
  // no new APK needed. offline.html (bundled) is shown when there is no connection.
  server: { url: 'https://healthnexus-bd.vercel.app', errorPath: 'offline.html' },
  android: { allowMixedContent: false },
}

export default config
