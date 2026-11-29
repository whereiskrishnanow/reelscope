import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Dev-only helper: lets the running app write precomputed sample signals to
 * src/data/sample-signals.json (see src/lib/devtools.ts). Not part of builds.
 */
function sampleSignalWriter(): Plugin {
  return {
    name: 'sample-signal-writer',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/save-sample-signals', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const parsed = JSON.parse(body);
          const out = path.resolve(__dirname, 'src/data/sample-signals.json');
          fs.writeFileSync(out, JSON.stringify(parsed) + '\n');
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ ok: true, bytes: body.length }));
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), sampleSignalWriter()],
  server: { port: 5179 },
});
