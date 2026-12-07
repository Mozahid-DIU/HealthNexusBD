import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The patient Android app: the same React app, built with VITE_APP=android (no landing
 * page, a tile home for patients) and packaged with Capacitor. The android/ project is
 * generated in CI (.github/workflows/android-app.yml), not kept in git.
 */
const config: CapacitorConfig = {
  appId: 'bd.healthnexus.app',
  appName: 'HealthNexus BD',
  webDir: 'dist',
  backgroundColor: '#0f1b2d',
  android: { allowMixedContent: false },
}

export default config
