import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Bundle-ul are ~560 kB, din care ethers v6 e cea mai mare parte. Aplicația rulează local,
    // deci un singur fișier JS e în regulă; limita implicită de 500 kB ar da warning la fiecare build.
    chunkSizeWarningLimit: 700,
  },
})
