import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // 相对路径：部署在域名根目录或 GitHub Pages 子目录都能用
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: '练习册84 · 健身打卡', short_name: '练习册84', description: '84 天训练、饮食与恢复记录，数据只存在本机',
        lang: 'zh-CN', start_url: './', scope: './', id: './', display: 'standalone', orientation: 'portrait',
        background_color: '#0f1113', theme_color: '#0f1113',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'], navigateFallback: 'index.html', cleanupOutdatedCaches: true },
    }),
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
})
