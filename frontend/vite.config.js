import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // A fixed port other than Vite's default 5173, so the app does not clash with other local
  // projects. strictPort: fail instead of silently moving to the next free port.
  server: { port: 5180, strictPort: true },
  preview: { port: 5181, strictPort: true },
  build: {
    // The bundle is ~560 kB, most of it ethers v6. The app runs locally, so a single JS file
    // is fine; the default 500 kB limit would emit a warning on every build.
    chunkSizeWarningLimit: 700,
  },
})
