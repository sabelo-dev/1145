import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import path from 'path'
import { brandLoader } from './vite-plugins/brandLoader'

/**
 * Standalone build of 1145 Fulfilment (operations console).
 * Shares src/ (UI kit, Supabase client, maps) with the main app but ships as
 * its own SPA so it can be deployed to its own domain, e.g. logistics.1145.io.
 *
 *   npm run dev:logistics     → http://localhost:8090
 *   npm run build:logistics   → dist-logistics/
 *
 * Set VITE_LOGISTICS_BASE_PATH (e.g. "/logistics") only when serving it under
 * a sub-path; it controls both the asset base and the router basename.
 */
export default defineConfig(({ mode }) => {
  const basePath = process.env.VITE_LOGISTICS_BASE_PATH || '/'
  return {
    root: path.resolve(__dirname, 'apps/logistics'),
    envDir: __dirname,
    publicDir: path.resolve(__dirname, 'public'),
    base: basePath.endsWith('/') ? basePath : `${basePath}/`,
    // Same 1145 start-up animation as the website, Driver and Orders apps.
    plugins: [react(), brandLoader()],
    // The console never registers for push notifications.
    define: { __ANDROID_PUSH_CONFIGURED__: 'false' },
    resolve: {
      alias: { '@': path.resolve(__dirname, './src') },
    },
    css: {
      postcss: path.resolve(__dirname, 'postcss.config.js'),
    },
    server: {
      port: 8090,
      fs: { allow: [__dirname] },
    },
    esbuild: mode === 'production' ? { drop: ['console', 'debugger'] } : {},
    build: {
      outDir: path.resolve(__dirname, 'dist-logistics'),
      emptyOutDir: true,
      target: 'es2020',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return
            if (/[\\/]node_modules[\\/](react|react-dom|react-router-dom|react-router)[\\/]/.test(id)) return 'react-vendor'
            if (id.includes('@supabase/supabase-js')) return 'supabase-vendor'
          },
        },
      },
    },
  }
})
