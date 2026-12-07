import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(process.argv[2]);
const pack = resolve(process.argv[3]);
const types = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const assets = Object.create(null);
for (const name of await readdir(join(source, 'site'))) {
  const type = types[extname(name)];
  if (!type) continue;
  let data = await readFile(join(source, 'site', name));
  if (name === 'index.html') {
    const head = '<meta name="noo-sync" content="enabled">\n  <meta name="noo-starter-pack" content="./starter-pack.json" data-tests="analyzers alkenes russian">';
    data = Buffer.from(data.toString('utf8').replace('</head>', `  ${head}\n</head>`));
  }
  assets['/' + name] = extname(name) === '.png' ? { type, base64: data.toString('base64') } : { type, text: data.toString('utf8') };
}
assets['/starter-pack.json'] = { type: types['.json'], text: await readFile(pack, 'utf8') };
const shared = (await readFile(join(source, 'site/sync.js'), 'utf8')).split('export function startSync')[0].replace('export function', 'function');
const api = await readFile(join(source, 'hosting/worker.js'), 'utf8');
const dist = join(target, 'dist');
await mkdir(join(dist, 'server'), { recursive: true });
await mkdir(join(dist, '.openai'), { recursive: true });
await writeFile(join(dist, 'server/index.js'), `const FILES = ${JSON.stringify(assets)};\n${shared}\n${api}`);
await copyFile(join(target, '.openai/hosting.json'), join(dist, '.openai/hosting.json'));
