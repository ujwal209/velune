import { defineConfig, loadEnv } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'

export default defineConfig(({ command, mode }) => {
  if (command === 'serve') {
    const keys = ['API_BASE_URL', 'AUTH_PROXY_SECRET', 'AUTH_CLIENT_IP_HEADER', 'ADMIN_HOST'] as const
    const env = loadEnv(mode, process.cwd(), [...keys])
    for (const key of keys) {
      if (env[key] !== undefined) process.env[key] ??= env[key]
    }
  }

  return {
    resolve: { tsconfigPaths: true },
    plugins: [tanstackStart(), viteReact(), ...(command === 'build' ? [nitro()] : [])],
  }
})
