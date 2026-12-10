import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

/**
 * The admin console: its own site and bundle, built from the shared code in
 * ../frontend/src ("@/…"). Packages come from ../frontend/node_modules through the
 * admin/node_modules link (npm run setup).
 */
const shared = path.resolve(__dirname, '../frontend')

export default defineConfig(({ mode }) => {
  if (mode === 'production' && !loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL) {
    throw new Error('VITE_API_URL is not set. Set it to the backend URL, e.g. https://<backend>.onrender.com/api')
  }

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': path.join(shared, 'src') },
    },
    // Its own cache, so it never clashes with the main site's dev server.
    cacheDir: '.vite',
    server: { port: 5174, fs: { allow: [shared, __dirname] } },
    preview: { port: 4174 },
  }
})
