/**
 * Build script.
 *
 *   npm run build   writes dist/index.html, one self-contained file
 *   npm run dev     serves http://localhost:5178 and rebuilds on every page load
 */
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import http from 'node:http';

const PORT = 5178;
const OUTPUT = 'dist/index.html';
const isDev = process.argv.includes('--serve');

/** Bundles the game and returns the finished HTML page. */
async function buildPage() {
  const result = await esbuild.build({
    entryPoints: ['src/main.js'],
    bundle: true,
    minify: !isDev,
    write: false,
    format: 'iife',
    target: 'es2022',
    logLevel: 'warning',
    define: { DEV: String(isDev) },
  });
  const script = result.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const art = fs.readFileSync('src/assets/loading.jpg', 'base64');
  return fs
    .readFileSync('src/index.html', 'utf8')
    .replace('/*ART*/', () => `data:image/jpeg;base64,${art}`)
    .replace('/*BUNDLE*/', () => script);
}

async function handleRequest(request, response) {
  if (request.url.startsWith('/favicon')) {
    response.writeHead(204);
    response.end();
    return;
  }
  try {
    const page = await buildPage();
    response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
    response.end(page);
  } catch (error) {
    response.writeHead(500);
    response.end(`<pre>${error.message}</pre>`);
  }
}

if (isDev) {
  http.createServer(handleRequest).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
} else {
  const page = await buildPage();
  fs.mkdirSync('dist', { recursive: true });
  fs.writeFileSync(OUTPUT, page);
  console.log(`${OUTPUT} ${Math.round(page.length / 1024)} KB`);
}
