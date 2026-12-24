import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: false,
    host: true,
    allowedHosts: [
      'localhost',
      // Semua subdomain tunnel Cloudflare (nama acak setiap kali tunnel dijalankan)
      '.trycloudflare.com'
    ],
    // Teruskan API & WebSocket ke backend Node (port 8000) lewat origin yang sama,
    // sehingga akses via tunnel/domain lain tidak kena CORS atau mixed content.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/socket.io': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        ws: true
      }
    }
  }
});

