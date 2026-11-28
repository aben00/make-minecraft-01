// Hands in SKYFALL ISLES, and can serve it locally.
//
//   node main.ts                 copy game/ and screenshots/ to $MAKEFUN_OUTPUT_DIR (or /output),
//                                validate them and write dossier.json with the make.fun library
//   node main.ts --serve         serve game/ on http://localhost:8080 (add --port 9000 to change)
//
// Node 22, standard library only.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const serveAt = args.indexOf('--serve');
const portAt = args.indexOf('--port');

const GAME_MAX_FILES = 993;
const GAME_MAX_BYTES = 48 * 1024 * 1024;
const SHOT_MAX_BYTES = 256 * 1024;
const SHOT_MAX_EDGE = 1280;
const SHOT_MIN_EDGE = 480;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function serve(port: number): void {
  const root = resolve(join(here, 'game'));
  createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      response.writeHead(400).end('bad request');
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = resolve(join(root, normalize(pathname)));
    // Refuse anything that escapes game/: join() alone would happily walk to ../..
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(403).end('forbidden');
      return;
    }
    let size: number;
    try {
      const stats = statSync(file);
      if (!stats.isFile()) throw new Error('not a file');
      size = stats.size;
    } catch {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': size,
      'cache-control': 'no-store',
    });
    createReadStream(file).pipe(response);
  }).listen(port, '127.0.0.1', () => {
    console.log(`Skyfall Isles is playable at http://localhost:${port}`);
  });
}

interface Entry {
  path: string;
  size: number;
}

function walk(dir: string, base = dir, out: Entry[] = []): Entry[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full, base, out);
    else if (stats.isFile()) out.push({ path: full.slice(base.length + 1).split(sep).join('/'), size: stats.size });
  }
  return out;
}

/** PNG and JPEG headers only: the gate measures real pixels, not the file extension. */
function imageSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length > 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

/** Local files an HTML file names, so a typo in a src/href is a check failure, not a 404. */
function localReferences(html: string): string[] {
  const found: string[] = [];
  for (const match of html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)) {
    const ref = match[1];
    if (/^(?:[a-z]+:|#|\/\/)/i.test(ref)) continue;
    found.push(ref.replace(/^\.\//, ''));
  }
  return found;
}

function validate(): string[] {
  const problems: string[] = [];
  const gameDir = join(here, 'game');
  const shotsDir = join(here, 'screenshots');
  if (!existsSync(gameDir)) return ['game/ is missing'];

  const files = walk(gameDir);
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  let dirs = 0;
  const countDirs = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        dirs += 1;
        countDirs(full);
      }
    }
  };
  countDirs(gameDir);
  if (files.length + dirs > GAME_MAX_FILES) problems.push(`game/ has ${files.length + dirs} files and directories; the cap is ${GAME_MAX_FILES}`);
  if (totalBytes > GAME_MAX_BYTES) problems.push(`game/ is ${(totalBytes / 1048576).toFixed(1)} MiB; the cap is 48 MiB`);
  for (const file of files) {
    if (Buffer.byteLength(file.path) > 1000) problems.push(`path over 1000 bytes: ${file.path}`);
  }

  const index = join(gameDir, 'index.html');
  if (!existsSync(index)) problems.push('game/index.html is missing');
  else if (statSync(index).size > 1048576) problems.push('game/index.html is over 1 MiB');
  else {
    const html = readFileSync(index, 'utf8');
    for (const ref of localReferences(html)) {
      if (!existsSync(join(gameDir, ref))) problems.push(`game/index.html references a missing file: ${ref}`);
    }
    if (!/<script[^>]+src=/.test(html)) problems.push('game/index.html loads no script');
  }

  for (const file of files) {
    if (!/\.(html|css|js|mjs)$/.test(file.path)) continue;
    const text = readFileSync(join(gameDir, file.path), 'utf8');
    const urls = text.match(/https?:\/\/[^\s"'<>)`]+/g) ?? [];
    for (const url of urls) problems.push(`${file.path} names an outside URL: ${url}`);
    if (/\.(js|mjs)$/.test(file.path)) {
      const imports = text.match(/(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g) ?? [];
      for (const raw of imports) {
        const spec = raw.slice(raw.indexOf("'") + 1, -1);
        if (spec.startsWith('data:')) continue;
        if (spec.startsWith('./') || spec.startsWith('../')) {
          const target = resolve(join(gameDir, file.path, '..', spec));
          if (!existsSync(target)) problems.push(`${file.path} imports a missing module: ${spec}`);
          continue;
        }
        if (spec.startsWith('/')) continue;
        problems.push(`${file.path} imports a bare specifier: ${spec}`);
      }
    }
  }

  if (!existsSync(shotsDir)) {
    problems.push('screenshots/ is missing');
    return problems;
  }
  const shots = readdirSync(shotsDir).filter((name) => !name.startsWith('.'));
  if (shots.length < 3 || shots.length > 4) problems.push(`screenshots/ has ${shots.length} images; the gate wants 3 or 4`);
  for (const name of shots) {
    const full = join(shotsDir, name);
    const stats = statSync(full);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)) problems.push(`bad screenshot name: ${name}`);
    if (stats.size > SHOT_MAX_BYTES) problems.push(`${name} is ${(stats.size / 1024).toFixed(0)} KiB; the cap is 256 KiB`);
    const size = imageSize(readFileSync(full));
    if (!size) {
      problems.push(`${name} is not a whole PNG or JPEG`);
      continue;
    }
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    if (long > SHOT_MAX_EDGE) problems.push(`${name} is ${size.width}x${size.height}; long side must be at most ${SHOT_MAX_EDGE}`);
    if (short < SHOT_MIN_EDGE) problems.push(`${name} is ${size.width}x${size.height}; short side must be at least ${SHOT_MIN_EDGE}`);
  }
  return problems;
}

function handIn(): void {
  const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const problems = validate();
  if (problems.length) {
    console.error('The entry is not ready:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, {
      text_max_bytes: 163840,
      screenshots: { max: 4, max_bytes: SHOT_MAX_BYTES },
      game_max_files: GAME_MAX_FILES,
      game_max_bytes: GAME_MAX_BYTES,
      game_path_max_bytes: 1000,
    }),
  );
  const gameFiles = walk(join(here, 'game'));
  const totalBytes = gameFiles.reduce((sum, file) => sum + file.size, 0);
  console.log(`Wrote ${out}/dossier.json`);
  console.log(`  game/     ${gameFiles.length} files, ${totalBytes} bytes`);
  console.log(`  shots/    ${readdirSync(join(here, 'screenshots')).length} screenshots`);
}

if (serveAt !== -1) {
  const requested = portAt === -1 ? 8080 : Number(args[portAt + 1]);
  serve(Number.isInteger(requested) && requested > 0 && requested < 65536 ? requested : 8080);
} else {
  handIn();
}
