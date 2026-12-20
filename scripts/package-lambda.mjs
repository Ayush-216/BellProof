import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const build = join(root, '.build', 'lambda');

function copy(source, destination, filter = () => true) {
  cpSync(join(root, source), join(build, destination), {
    recursive: true,
    filter: (path) => {
      const rel = relative(join(root, source), path);
      if (!rel) return true;
      if (rel.includes('node_modules') || rel.includes('dist')) return false;
      if (rel.endsWith('.test.js') || rel.endsWith('.sqlite') || rel.endsWith('.pdf')) return false;
      if (rel === '.env' || rel.startsWith('.env.')) return rel === '.env.example';
      return filter(rel);
    },
  });
}

rmSync(build, { recursive: true, force: true });
mkdirSync(build, { recursive: true });

copy('api', 'api', (rel) => !rel.startsWith('ai/benchmark') && !rel.startsWith('ai/reports'));
copy('engine', 'engine', (rel) => !rel.startsWith('tests'));
copy('intake', 'intake', (rel) => !rel.startsWith('test') && !rel.startsWith('evidence'));
copy('data/fixtures', 'data/fixtures');
for (const file of ['package.json', 'package-lock.json']) {
  cpSync(join(root, file), join(build, file));
}

execFileSync(
  process.platform === 'win32' ? 'npm.cmd' : 'npm',
  ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
  { cwd: build, stdio: 'inherit' },
);

// Workspace links and installer metadata are not needed by Lambda and can
// confuse ZIP packaging. Runtime imports resolve from node_modules directly.
for (const name of ['bellproof-api', 'bellproof-engine', 'bellproof-intake', 'bellproof-web']) {
  rmSync(join(build, 'node_modules', name), { recursive: true, force: true });
}
for (const file of ['package.json', 'package-lock.json']) {
  rmSync(join(build, file), { force: true });
}
// pdfjs-dist treats @napi-rs/canvas as optional; the reviewed cloud path does
// not render PDFs, and the native binaries dominate the deployment package.
rmSync(join(build, 'node_modules', '@napi-rs'), { recursive: true, force: true });
rmSync(join(build, 'node_modules', '.bin'), { recursive: true, force: true });

function size(path) {
  if (!existsSync(path)) return 0;
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.size;
  return readdirSync(path).reduce((total, name) => total + size(join(path, name)), 0);
}

const forbidden = [];
function scan(path) {
  for (const name of readdirSync(path)) {
    const child = join(path, name);
    if (statSync(child).isDirectory()) scan(child);
    else if (/\.(pdf|sqlite|db)$/i.test(name) || name === '.env') forbidden.push(relative(build, child));
  }
}
scan(build);
if (forbidden.length) throw new Error(`Forbidden files in Lambda package: ${forbidden.join(', ')}`);

console.log(`Lambda package: ${build}`);
console.log(`Uncompressed size: ${(size(build) / 1024 / 1024).toFixed(1)} MiB`);
