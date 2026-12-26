import {defineConfig, loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
import {liveKitLocal} from './scripts/livekit-local.mjs'
import { arch, cwd, platform } from 'node:process'

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, cwd())
  const local = command === 'serve' && mode === 'development' && platform === 'win32' &&
    arch === 'x64' && env.VITE_OCTOPUS_LIVEKIT_LOCAL !== '0' && !env.VITE_OCTOPUS_LIVEKIT_TOKEN_ENDPOINT
  return {
    server: { host: '127.0.0.1', port: 5173, strictPort: true, allowedHosts: ['wails.localhost'] },
    plugins: [react(), ...(local ? [liveKitLocal()] : [])],
    define: { 'import.meta.env.OCTOPUS_LIVEKIT_LOCAL': JSON.stringify(local) },
  }
})
