import { cpSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const TYPESCRIPT = '/opt/homebrew/lib/node_modules/eas-cli/node_modules/typescript';

export function copyTypeScript(cwd) {
  const modul = join(cwd, 'node_modules');
  mkdirSync(join(modul, '.bin'), { recursive: true });
  cpSync(TYPESCRIPT, join(modul, 'typescript'), { recursive: true });
  symlinkSync('../typescript/bin/tsc', join(modul, '.bin/tsc'));
}

export function copyRust(harness) {
  const target = (process.arch === 'arm64' ? 'aarch64' : 'x86_64') + '-apple-darwin';
  const source = join(homedir(), '.rustup/toolchains', 'stable-' + target);
  const resolveDestination = join(harness, '.rust-toolchain');
  mkdirSync(join(resolveDestination, 'bin'), { recursive: true });
  for (const bin of ['cargo', 'rustc', 'rustdoc']) {
    cpSync(join(source, 'bin', bin), join(resolveDestination, 'bin', bin));
  }
  const lib = join(resolveDestination, 'lib');
  mkdirSync(join(lib, 'rustlib', target), { recursive: true });
  for (const name of readdirSync(join(source, 'lib')).filter((name) => name.endsWith('.dylib'))) {
    cpSync(join(source, 'lib', name), join(lib, name));
  }
  const std = join('rustlib', target, 'lib');
  cpSync(join(source, 'lib', std), join(lib, std), { recursive: true });
}
