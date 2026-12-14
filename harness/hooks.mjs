import { realpathSync } from 'node:fs';
import { isAbsolute, matchesGlob, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheck } from './check-process.mjs';
import { settings } from './settings.mjs';

const HARNESS = fileURLToPath(new URL('./', import.meta.url));

async function run({ argv, timeoutMs = 10_000 }, cwd, signal) {
  if (!Array.isArray(argv) || typeof argv[0] !== 'string' || !isAbsolute(argv[0]) ||
      !argv.every((arg) => typeof arg === 'string') || !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 || timeoutMs > 60_000) {
    throw new Error('Supply hook arguments with an absolute executable path and a timeout of 1 to 60,000 ms.');
  }
  const executable = realpathSync(argv[0]);
  if (executable !== realpathSync(process.execPath) &&
      !executable.startsWith(HARNESS) && !/^\/(?:usr\/)?s?bin\//.test(executable)) {
    throw new Error('The hook executable must belong to the system, launcher Node installation, or harness.');
  }
  const result = await runCheck(executable, argv.slice(1), {
    cwd, signal, timeoutMs,
    env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', TMPDIR: process.env.TMPDIR ?? '/tmp' },
  });
  return (result.error || 'status ' + result.code) + (result.output ? '\n' + result.output : '');
}

export function registerHooks(pi, hooks) {
  if (!hooks.length) return;
  pi.on('tool_result', async (event, ctx) => {
    if (!['write', 'edit'].includes(event.toolName) || event.isError || ctx.signal?.aborted) return;
    const path = event.input.path;
    if (typeof path !== 'string' || !path) return;
    const local = relative(ctx.cwd, resolve(ctx.cwd, path));
    if (!local || local === '..' || local.startsWith('../') || isAbsolute(local)) return;
    const content = [...event.content];
    for (const hook of hooks) {
      if (ctx.signal?.aborted) break;
      try {
        if (!matchesGlob(local, hook.glob)) continue;
        const result = await run(hook, ctx.cwd, ctx.signal);
        content.push({ type: 'text', text: 'Hook (' + hook.glob + ') — ' + result });
      } catch (err) {
        content.push({ type: 'text', text: 'Hook failed: ' + err.message });
      }
    }
    return { content };
  });
}

export default function (pi) {
  registerHooks(pi, settings.hooks);
}
