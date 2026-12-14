import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * Privacy lock: the built page may only load files from its own origin. The browser blocks
 * every request to any other address, so journal data can't be sent anywhere. Only added to the production build (the dev server needs inline scripts).
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // lightweight-charts sets inline styles
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

const csp = (): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
})

// base './' so the build works under any GitHub Pages path (/trading-journal/)
export default defineConfig({
  base: './',
  plugins: [react(), csp()],
})
