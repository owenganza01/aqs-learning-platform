import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/*
 * Phase 3 (Phase 2 asset work): link previews need an absolute image address. Render sets RENDER_EXTERNAL_URL
 * during its builds (the site's own address, staging or production); elsewhere the path stays relative.
 */
function siteOrigin(): Plugin {
  const origin = (process.env.RENDER_EXTERNAL_URL ?? '').replace(/\/+$/, '')
  return {
    name: 'aqs-site-origin',
    transformIndexHtml: (html) => html.replaceAll('%AQS_SITE_ORIGIN%', /^https:\/\/[a-z0-9.-]+$/i.test(origin) ? origin : ''),
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), siteOrigin()],
})
