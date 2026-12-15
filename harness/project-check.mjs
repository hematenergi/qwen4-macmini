import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isInside, resolveProjectPath } from './project-path.mjs';
import { runCheck } from './check-process.mjs';

const COMMANDS = new Map([
  ['npm test', ['npm', ['test', '--ignore-scripts', '--offline', '--script-shell=/bin/sh']]],
  ...['test', 'lint', 'typecheck', 'build'].map((name) =>
    ['npm run ' + name, ['npm', ['run', name, '--ignore-scripts', '--offline', '--script-shell=/bin/sh']]]),
  ['tsc --noEmit', ['./node_modules/.bin/tsc', ['--noEmit']]],
  ['pytest', ['pytest', []]],
  ['cargo check', ['cargo', ['check', '--offline']]],
  ['cargo test', ['cargo', ['test', '--offline']]],
  ['go test', ['go', ['test', './...']]],
  ['go vet', ['go', ['vet', './...']]],
]);

async function isExecutable(path) {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function verifyProject(bin, root, folder) {
  const marker = { npm: ['package.json'], cargo: ['Cargo.toml'], go: ['go.mod', 'go.work'] }[bin];
  if (!marker) return;
  for (let dir = folder; isInside(root, dir); dir = dirname(dir)) {
    for (const name of marker) {
      const path = join(dir, name);
      const info = await stat(path).catch(() => undefined);
      if (!info?.isFile()) continue;
      if (!isInside(root, await realpath(path))) throw new Error(name + ' points outside the project.');
      return;
    }
    if (dir === root) break;
  }
  throw new Error('Could not find ' + marker.join(' or ') + ' in the project.');
}

async function shimRustup(file, resolved) {
  if (basename(resolved) === 'rustup') return true;
  const shim = await stat(join(dirname(file), 'rustup')).catch(() => undefined);
  if (!shim) return false;
  const candidate = await stat(resolved);
  return candidate.dev === shim.dev && candidate.ino === shim.ino;
}

async function directRust(path, root, env) {
  const copy = fileURLToPath(new URL('./.rust-toolchain/', import.meta.url));
  const local = env.LOCAL_AGENT_RUST_COPY === '1' ? [join(copy, 'bin')] : [];
  for (const dir of [...local, ...path]) {
    const file = join(dir, 'cargo');
    if (!await isExecutable(file)) continue;
    const cargo = await realpath(file);
    const rustc = join(dirname(cargo), 'rustc');
    const rustdoc = join(dirname(cargo), 'rustdoc');
    const binaries = [cargo, rustc, rustdoc];
    const fromCopy = local.includes(dir);
    let allSafe = true;
    for (const bin of binaries) {
      if (!await isExecutable(bin)) {
        allSafe = false;
        break;
      }
      const resolved = await realpath(bin);
      if ((fromCopy ? !isInside(copy, resolved) : isInside(root, resolved)) ||
          await shimRustup(bin === cargo ? file : bin, resolved)) {
        allSafe = false;
        break;
      }
    }
    if (allSafe) return { cargo, rustc, rustdoc };
  }
  throw new Error('Direct Cargo, rustc, and rustdoc executables are required. Rustup shims may download a toolchain.');
}

export async function prepareCheck(name, cwd, folder = '.', env = process.env) {
  if (!COMMANDS.has(name)) throw new Error('Choose a supported project check command.');
  const { root, target, info } = await resolveProjectPath(cwd, folder);
  if (!info.isDirectory()) throw new Error('The check path must be a directory.');
  const [bin, args] = COMMANDS.get(name);
  await verifyProject(bin, root, target);
  const path = (env.PATH || '').split(delimiter).filter((p) => isAbsolute(p) && !isInside(root, p));
  const npmNode = join(dirname(process.execPath), 'npm');
  const local = bin.startsWith('./') ? join(target, bin) : join(target, '.venv/bin/pytest');
  let executable;
  const rust = bin === 'cargo' ? await directRust(path, root, env) : undefined;
  if (rust) {
    executable = rust.cargo;
    path.unshift(dirname(rust.cargo));
  } else if ((bin.startsWith('./') || bin === 'pytest') && await isExecutable(local)) {
    const resolved = await realpath(local);
    if (!isInside(root, resolved)) throw new Error('The local executable must stay within the project.');
    executable = local;
  } else if (!bin.startsWith('./')) {
    const candidate = bin === 'npm' ? [npmNode] : path.map((p) => join(p, bin));
    for (const file of candidate) {
      if (!await isExecutable(file)) continue;
      const resolved = await realpath(file);
      if (isInside(root, resolved)) continue;
      executable = file;
      break;
    }
  }
  if (!executable) throw new Error(bin + ' is unavailable in the project and on PATH.');
  return {
    executable, args, cwd: target,
    env: {
      PATH: path.join(delimiter), HOME: env.HOME, TMPDIR: env.TMPDIR, LANG: 'en_US.UTF-8',
      npm_config_offline: 'true', npm_config_ignore_scripts: 'true', npm_config_update_notifier: 'false',
      GOTOOLCHAIN: 'local', GOPROXY: 'off', GOSUMDB: 'off', CARGO_NET_OFFLINE: 'true',
      PYTHONDONTWRITEBYTECODE: '1',
      ...(rust && { RUSTC: rust.rustc, RUSTDOC: rust.rustdoc }),
    },
  };
}

export default function (pi) {
  pi.registerTool({
    name: 'check_project', label: 'Check Project',
    description: 'Run an approved project check with installed tools and dependencies.',
    parameters: {
      type: 'object',
      properties: { commandName: { type: 'string', enum: [...COMMANDS.keys()] }, folder: { type: 'string' } },
      required: ['commandName'],
    },
    async execute(_id, p, signal, _update, ctx) {
      const { executable, args, ...options } = await prepareCheck(p.commandName, ctx.cwd, p.folder);
      const result = await runCheck(executable, args, { ...options, signal, timeoutMs: 120_000 });
      const status = result.error || 'status ' + result.code;
      return { content: [{ type: 'text', text: p.commandName + ' — ' + status +
        (result.output ? '\n' + result.output : '') }], details: { ran: result.ran }, isError: Boolean(result.error) || result.code !== 0 };
    },
  });
}
