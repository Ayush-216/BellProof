import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, realpath, readdir, copyFile, rename, rm } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import yazl from 'yazl';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] ?? join(root, 'dist', 'lambda', 'bellproof-api.zip'));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run npm run package:lambda.');
const tempParent = await realpath(tmpdir());
const stage = await mkdtemp(join(tempParent, 'bellproof-lambda-'));
const zip = new yazl.ZipFile();
const fixedTime = new Date('2020-01-01T00:00:00Z');

const manifestPaths = ['package.json', 'package-lock.json', 'web/package.json'];
const tracked = execFileSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    'api',
    'engine',
    'intake',
    'data/fixtures/documents.json',
  ],
  { cwd: root, encoding: 'utf8' },
).split('\0');
const sources = [
  ...new Set(
    tracked.filter(
      (path) =>
        path === 'data/fixtures/documents.json' ||
        (/^(api|engine|intake)\//.test(path) &&
          /(?:\.(?:js|sql|cedar)|\/package\.json)$/.test(path) &&
          !path
            .split('/')
            .some(
              (segment) =>
                segment.startsWith('.') ||
                ['test', 'tests', 'node_modules', 'benchmark'].includes(segment),
            ) &&
          !/\.test\.js$/.test(path)),
    ),
  ),
];

async function copy(path) {
  const destination = join(stage, path);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(root, path), destination);
}

async function addDirectory(relative) {
  const rows = await readdir(join(stage, relative), { withFileTypes: true });
  for (const entry of rows.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    if (entry.name === '.bin' || entry.name === '.package-lock.json') continue;
    const path = relative + '/' + entry.name;
    if (entry.isDirectory()) await addDirectory(path);
    else if (entry.isFile())
      zip.addFile(join(stage, path), path, { mtime: fixedTime, mode: 0o100644 });
  }
}

try {
  for (const path of [...manifestPaths, ...sources]) await copy(path);
  const install = spawnSync(
    process.execPath,
    [
      npmCli,
      'ci',
      '--omit=dev',
      '--omit=optional',
      '--ignore-scripts',
      '--workspace',
      'api',
      '--workspace',
      'engine',
      '--workspace',
      'intake',
      '--no-audit',
      '--no-fund',
    ],
    {
      cwd: stage,
      stdio: 'inherit',
    },
  );
  if (install.status !== 0) throw new Error('Lambda dependency installation failed.');
  // This Lambda pins reviewed extraction and uses S3 checksums. Keep the
  // PDF parser in the local workspace, outside the deployed archive.
  const parser = join(stage, 'node_modules', 'pdfjs-dist');
  try {
    await rename(parser, join(stage, 'local-only-pdf-parser'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  // Only the Node.js Cedar binding is used by the server-side policy adapter.
  for (const variant of ['esm', 'web']) {
    await rename(
      join(stage, 'node_modules', '@cedar-policy', 'cedar-wasm', variant),
      join(stage, 'local-only-cedar-' + variant),
    );
  }
  const check = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import {handler} from './api/lambda.js'; if(typeof handler!=='function') process.exit(1)",
    ],
    { cwd: stage, stdio: 'inherit' },
  );
  if (check.status !== 0) throw new Error('The packaged Lambda handler could not load.');
  await mkdir(dirname(output), { recursive: true });
  zip.addFile(join(stage, 'package.json'), 'package.json', { mtime: fixedTime, mode: 0o100644 });
  for (const path of ['api', 'engine', 'intake', 'data', 'node_modules']) await addDirectory(path);
  const written = pipeline(zip.outputStream, createWriteStream(output));
  zip.end();
  await written;
  console.log('Lambda package written to ' + output);
} finally {
  const verified = await realpath(stage);
  if (dirname(verified) !== tempParent || !basename(verified).startsWith('bellproof-lambda-')) {
    throw new Error('Could not verify the temporary packaging directory for cleanup.');
  }
  await rm(verified, { recursive: true, force: true });
}
