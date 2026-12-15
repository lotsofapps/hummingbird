import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildLlmsTxt } from './src/guide/llms';

const creatorApi = process.env.CREATOR_API_PROXY ?? 'http://localhost:3000';
const guideFile = fileURLToPath(
  new URL('../../docs/guide/hummingbird-guide.md', import.meta.url),
);

function readGuide(): string {
  return readFileSync(guideFile, 'utf8');
}

/** Serve and emit the raw guide and agent index from the one Markdown source. */
function guideFiles(): Plugin {
  return {
    name: 'hummingbird-guide-files',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        if (path !== '/guide.md' && path !== '/llms.txt') {
          next();
          return;
        }
        const markdown = readGuide();
        const body = path === '/guide.md' ? markdown : buildLlmsTxt(markdown);
        response.statusCode = 200;
        response.setHeader(
          'Content-Type',
          path === '/guide.md'
            ? 'text/markdown; charset=utf-8'
            : 'text/plain; charset=utf-8',
        );
        response.setHeader('Cache-Control', 'no-cache');
        response.end(body);
      });
    },
    generateBundle() {
      const markdown = readGuide();
      this.emitFile({ type: 'asset', fileName: 'guide.md', source: markdown });
      this.emitFile({
        type: 'asset',
        fileName: 'llms.txt',
        source: buildLlmsTxt(markdown),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), guideFiles()],
  server: {
    proxy: {
      '/v1': creatorApi,
      '/auth': creatorApi,
    },
  },
});
