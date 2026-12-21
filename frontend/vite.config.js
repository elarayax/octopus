import {defineConfig, loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
import {liveKitLocal} from './scripts/livekit-local.mjs'

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd())
  const local = command === 'serve' && mode === 'development' && process.platform === 'win32' &&
    process.arch === 'x64' && env.VITE_OCTOPUS_LIVEKIT_LOCAL !== '0' && !env.VITE_OCTOPUS_LIVEKIT_TOKEN_ENDPOINT
  return {
    plugins: [react(), ...(local ? [liveKitLocal()] : [])],
    define: { 'import.meta.env.OCTOPUS_LIVEKIT_LOCAL': JSON.stringify(local) },
  }
})
