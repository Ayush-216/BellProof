import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const configPath = join(root, '.bellproof-cloud.json');

export function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith('--')) continue;
    const key = value.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      index += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

export function cloudOptions(args = {}) {
  const saved = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {};
  const requestedProfile =
    args.profile ?? process.env.AWS_PROFILE ?? saved.profile ?? 'bellproof';
  const profile = ['none', 'ambient', ''].includes(requestedProfile)
    ? null
    : requestedProfile;
  if (!profile) delete process.env.AWS_PROFILE;
  return {
    candidate: args.candidate ?? process.env.BELLPROOF_CANDIDATE ?? saved.candidate ?? 'sourabh',
    region: args.region ?? process.env.AWS_REGION ?? saved.region ?? 'us-east-1',
    profile,
    stackName:
      args.stack ??
      process.env.BELLPROOF_STACK ??
      saved.stackName ??
      `bellproof-step6-${args.candidate ?? process.env.BELLPROOF_CANDIDATE ?? saved.candidate ?? 'sourabh'}`,
    saved,
  };
}

export function awsArgs(options) {
  return ['--region', options.region, ...(options.profile ? ['--profile', options.profile] : [])];
}

export function run(command, args, { capture = false, env = process.env, cwd = root } = {}) {
  const executable = process.platform === 'win32' && command === 'sam' ? 'sam.cmd' : command;
  const result = spawnSync(executable, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(executable),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = capture ? `\n${result.stdout ?? ''}\n${result.stderr ?? ''}` : '';
    throw new Error(`${command} ${args.join(' ')} failed with exit ${result.status}.${detail}`);
  }
  return capture ? result.stdout.trim() : '';
}

export function runJson(command, args, options) {
  const output = run(command, args, { ...options, capture: true });
  return output ? JSON.parse(output) : null;
}

export function requireCommand(command, versionArgs = ['--version']) {
  try {
    return run(command, versionArgs, { capture: true }).split('\n')[0];
  } catch {
    throw new Error(`${command} is required and was not found on PATH.`);
  }
}

export function stackOutputs(options) {
  const result = runJson('aws', [
    'cloudformation',
    'describe-stacks',
    '--stack-name',
    options.stackName,
    ...awsArgs(options),
    '--output',
    'json',
  ]);
  const stack = result.Stacks?.[0];
  if (!stack) throw new Error(`Stack ${options.stackName} was not found.`);
  return Object.fromEntries((stack.Outputs ?? []).map(({ OutputKey, OutputValue }) => [OutputKey, OutputValue]));
}

export function saveConfig(config) {
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Small store-only ZIP writer for the Amplify manual deployment artifact.
// This avoids a platform-specific zip executable in the deploy path.
export function zipDirectory(source, destination) {
  const files = [];
  function walk(path) {
    for (const name of readdirSync(path)) {
      const child = join(path, name);
      if (statSync(child).isDirectory()) walk(child);
      else files.push(child);
    }
  }
  walk(source);
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const file of files.sort()) {
    const name = relative(source, file).replaceAll('\\', '/');
    const nameBuffer = Buffer.from(name);
    const data = readFileSync(file);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    chunks.push(local, nameBuffer, data);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(nameBuffer.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  }
  const centralSize = central.reduce((total, chunk) => total + chunk.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  writeFileSync(destination, Buffer.concat([...chunks, ...central, end]));
}

export function npmCommand() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

export function execNodeScript(script, args = [], env = process.env) {
  execFileSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    env,
    stdio: 'inherit',
  });
}


export function awsRequestHandler() {
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (!proxy) return undefined;
  const require = createRequire(import.meta.url);
  const { HttpsProxyAgent } = require('https-proxy-agent');
  const { NodeHttpHandler } = require('@smithy/node-http-handler');
  return new NodeHttpHandler({ httpsAgent: new HttpsProxyAgent(proxy) });
}
