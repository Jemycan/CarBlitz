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
const PICTURES = ['city', 'driving', 'snow', 'desert', 'garage', 'jump', 'race', 'trailer-cover'];

/** Where players find the game. Search engines and shared links are told this address. */
const SITE = 'https://carblitz.pages.dev';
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
    .replaceAll('%SITE%', SITE)
    .replace('/*ART*/', () => picture('loading.jpg'))
    .replace('/*TRAILER_COVER*/', () => picture('trailer-cover.jpg'))
    .replace('/*BUNDLE*/', () => script);
}

/** Everything on the site besides the game itself, by path: the about page, icons, pictures and search files. */
function otherFiles() {
  const files = { 'carblitz-trailer.mp4': fs.readFileSync(TRAILER) };
  const feedback = fs.readFileSync('src/config/links.js', 'utf8').match(/https:[^']+/)[0];
  for (const name of fs.readdirSync('src/site')) {
    const file = fs.readFileSync(`src/site/${name}`);
    const isText = /\.(html|txt|xml)$/.test(name);
    files[name] = isText ? `${file}`.replaceAll('%SITE%', SITE).replaceAll('%FEEDBACK%', feedback) : file;
  }
  for (const name of PICTURES) files[`media/${name}.jpg`] = fs.readFileSync(`docs/media/${name}.jpg`);
  return files;
}

const TYPES = {
  html: 'text/html',
  mp4: 'video/mp4',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
};

async function handleRequest(request, response) {
  const path = request.url.slice(1).split('?')[0];
  if (path) {
    const name = path === 'about' ? 'about.html' : path;
    const file = otherFiles()[name];
    const type = TYPES[name.split('.').pop()] || 'text/plain';
    response.writeHead(file ? 200 : 404, { 'content-type': type });
    response.end(file);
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
  fs.mkdirSync('dist/media', { recursive: true });
  for (const [name, file] of Object.entries(otherFiles())) fs.writeFileSync(`dist/${name}`, file);
  console.log(`${OUTPUT} ${Math.round(page.length / 1024)} KB`);
}
