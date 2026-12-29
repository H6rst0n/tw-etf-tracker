import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'page-security',
      apply: 'build',
      transformIndexHtml(html) {
        const google = Boolean(
          loadEnv('production', process.cwd(), 'VITE_GOOGLE_CLIENT_ID').VITE_GOOGLE_CLIENT_ID,
        )
        const policy = [
          "default-src 'self'",
          "script-src 'self'" + (google ? ' https://accounts.google.com/gsi/client' : ''),
          "style-src 'self' 'unsafe-inline'" + (google ? ' https://accounts.google.com/gsi/style' : ''),
          "connect-src 'self' https://api.finmindtrade.com/api/" +
            (google
              ? ' https://accounts.google.com/gsi/ https://www.googleapis.com/drive/ https://www.googleapis.com/upload/ https://openidconnect.googleapis.com/v1/userinfo'
              : ''),
          google ? 'frame-src https://accounts.google.com/gsi/' : "frame-src 'none'",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'self'",
          "img-src 'self' data:",
        ].join('; ')
        return html.replace(
          '<head>',
          '<head>\n<meta http-equiv="Content-Security-Policy" content="' + policy + '">',
        )
      },
    },
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 580 },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.mjs'], environment: 'node' },
})
