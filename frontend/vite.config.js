import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => {
  // Server-only Vite config: never expose appsettings or credentials to the browser.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    test: { environment: 'jsdom', include: ['src/**/*.test.jsx'] },
    server: { host: '127.0.0.1', port: 5173, strictPort: true,
      proxy: { '/api': { target: env.API_PROXY_TARGET || 'http://localhost:8080', changeOrigin: true } } },
    build: { outDir: '../wwwroot', emptyOutDir: false, assetsDir: 'react-assets' },
  };
});
