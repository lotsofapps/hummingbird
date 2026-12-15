import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const creatorApi = process.env.CREATOR_API_PROXY ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/v1/public': creatorApi,
      '/v1/orders': creatorApi,
    },
  },
});
