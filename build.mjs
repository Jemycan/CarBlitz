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
const TRAILER = 'docs/media/carblitz-trailer.mp4';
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
  const picture = name => `data:image/jpeg;base64,${fs.readFileSync(`src/assets/${name}`, 'base64')}`;
  return fs
    .readFileSync('src/index.html', 'utf8')
    .replace('/*ART*/', () => picture('loading.jpg'))
    .replace('/*TRAILER_COVER*/', () => picture('trailer-cover.jpg'))
    .replace('/*BUNDLE*/', () => script);
}

async function handleRequest(request, response) {
  if (request.url.startsWith('/favicon')) {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.url.endsWith('.mp4')) {
    const video = fs.readFileSync(TRAILER);
    response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': video.length });
    response.end(video);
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
  fs.copyFileSync(TRAILER, 'dist/carblitz-trailer.mp4');
  fs.copyFileSync('src/assets/headers.txt', 'dist/_headers');
  console.log(`${OUTPUT} ${Math.round(page.length / 1024)} KB`);
}
