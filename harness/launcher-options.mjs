import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HARNESS = fileURLToPath(new URL('.', import.meta.url));
const EXTENSIONS = [
  'required-files', 'exa-search', 'open-page', 'browser', 'capture-page',
  'inspect-elements', 'memory', 'mcp', 'hooks', 'shell-domain', 'project-check', 'edit-cycle', 'code-navigation',
  'research-recovery',
];

export function launcherOptions(cwd) {
  const options = ['--no-skills', '--no-context-files', '--exclude-tools',
    process.env.LITTLE_CODER_SUBAGENT === '1' ? 'websearch,webfetch,dispatch' : 'websearch,webfetch'];
  if (process.env.LOCAL_AGENT_HARNESS_DISABLED === '1') return options;
  for (const name of EXTENSIONS) options.push('-e', join(HARNESS, name + '.mjs'));
  const skills = join(HARNESS, 'skills');
  for (const folder of readdirSync(skills).sort()) {
    const skill = join(skills, folder, 'SKILL.md');
    if (!existsSync(skill)) continue;
    if (!realpathSync(skill).startsWith(skills + '/')) throw new Error('Skill path is outside the harness.');
    options.push('--skill', skill);
  }
  options.push('--append-system-prompt', join(HARNESS, 'AGENTS.md'));
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const instructions = resolve(cwd, name);
    if (existsSync(instructions)) options.push('--append-system-prompt', instructions);
  }
  return options;
}

// little-coder spawns Pi, which spawns the next little-coder for dispatch.
// NODE_OPTIONS carries the parent check across both entry points.
const entry = process.argv[1];
const littleCoder = entry && entry === process.env.LOCAL_AGENT_ENTRY;
const pi = process.env.LOCAL_AGENT_ENTRY && process.env.LITTLE_CODER_EXTENSION_MANIFEST &&
  entry?.endsWith('/@earendil-works/pi-coding-agent/dist/cli.js');
if (littleCoder || pi) {
  if (pi || process.env.LITTLE_CODER_SUBAGENT === '1') {
    const parent = Number(process.env.LOCAL_AGENT_DISPATCH_PARENT);
    // macOS reparents orphan processes to launchd. Check at startup and poll
    // so a child also exits when its parent dies before the child starts.
    const checkParent = () => {
      if (!Number.isSafeInteger(parent) || parent <= 1 || process.ppid !== parent) process.exit(1);
    };
    checkParent();
    setInterval(checkParent, 250).unref();
  }
  process.env.LOCAL_AGENT_DISPATCH_PARENT = String(process.pid);
  if (littleCoder) process.argv.splice(2, 0, ...launcherOptions(process.cwd()));
}
