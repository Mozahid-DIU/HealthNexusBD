import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

/**
 * The admin console: its own site and bundle, built from the shared code in
 * ../frontend/src ("@/…"). Packages come from ../frontend/node_modules through the
 * admin/node_modules link (npm run setup).
 */
const shared = path.resolve(__dirname, '../frontend')

/** Open the connection to the API while the page loads (saves a round trip on the first call). */
function preconnectApi(apiUrl: string | undefined): Plugin {
  return {
    name: 'preconnect-api',
    transformIndexHtml() {
      if (!apiUrl || !/^https?:\/\//.test(apiUrl)) return []
      return [{ tag: 'link', attrs: { rel: 'preconnect', href: new URL(apiUrl).origin, crossorigin: '' }, injectTo: 'head' }]
    },
  }
}

export default defineConfig(({ mode }) => {
  if (mode === 'production' && !loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL) {
    throw new Error('VITE_API_URL is not set. Set it to the backend URL, e.g. https://<backend>.onrender.com/api')
  }

  return {
    plugins: [react(), tailwindcss(), preconnectApi(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL)],
    resolve: {
      alias: { '@': path.join(shared, 'src') },
    },
    // Its own cache, so it never clashes with the main site's dev server.
    cacheDir: '.vite',
    server: { port: 5174, fs: { allow: [shared, __dirname] } },
    preview: { port: 4174 },
  }
})
