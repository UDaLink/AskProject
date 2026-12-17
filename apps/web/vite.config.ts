import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 相对 base：同一份构建产物可部署到 GitHub Pages 子路径、Cloudflare Pages 根路径或任意静态目录
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});