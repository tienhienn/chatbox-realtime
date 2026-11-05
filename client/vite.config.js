import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devPort = Number(env.VITE_PORT) || 5173;
  const proxyTarget = (
    env.VITE_BACKEND_PROXY_TARGET ||
    env.VITE_SOCKET_URL ||
    (env.VITE_API_URL ? env.VITE_API_URL.replace(/\/api\/?$/, '') : '')
  ).trim();

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: devPort,
      host: true,
      ...(proxyTarget
        ? {
            proxy: {
              '/uploads': {
                target: proxyTarget,
                changeOrigin: true,
              },
            },
          }
        : {}),
    },
  };
});
