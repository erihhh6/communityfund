import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // The bundle is ~560 kB, most of it ethers v6. The app runs locally, so a single JS file
    // is fine; the default 500 kB limit would emit a warning on every build.
    chunkSizeWarningLimit: 700,
  },
})
