import { access } from 'node:fs/promises';
import { basename, dirname, extname, join, sep } from 'node:path';
import { compileFunction } from 'node:vm';
import { readText, isInside, resolveProjectPath } from './project-path.mjs';
import { runCheck } from './check-process.mjs';
import { parseJavaScript } from './js-parser.mjs';

const EDIT_TOOLS = new Set(['edit', 'write']);
const CHECK_REMINDER = 'Files changed in this turn. Run the relevant check_project command before answering, or explain why the check is unavailable. Then restate the complete final answer because the UI keeps the latest answer.';
const CODE_PATH = /\.(?:[cm]?[jt]sx?|py|rs|go|json|toml)$/i;
const MANIFESTS = ['package.json', 'tsconfig.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'setup.py', 'pytest.ini'];

// Remind the agent only when a code file belongs to a project we can check.
async function needsCheck(cwd, path) {
  if (typeof path !== 'string' || !CODE_PATH.test(path)) return false;
  try {
    const { root, target } = await resolveProjectPath(cwd, path);
    for (let dir = dirname(target); isInside(root, dir); dir = dirname(dir)) {
      for (const name of MANIFESTS) {
        if (await access(join(dir, name)).then(() => true, () => false)) return true;
      }
      if (dir === root) break;
    }
  } catch {
    return false;
  }
  return false;
}

function formatJson(target) {
  const name = basename(target).toLowerCase();
  if (/\.(?:jsonc|code-workspace)$/.test(name)) return 'jsonc';
  if (!name.endsWith('.json')) return undefined;
  return /^(?:tsconfig|jsconfig).*\.json$|^(?:deno|biome)\.json$|\.config\.json$/.test(name) ||
    target.split(sep).some((folder) => ['.vscode', '.devcontainer'].includes(folder)) ? 'jsonc' : 'json';
}

function stripJsonComments(text) {
  const withoutComments = text.replace(/^\uFEFF/, ' ').replace(
    /"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    (parts) => parts[0] === '"' ? parts : parts.replace(/[^\r\n]/g, ' '),
  );
  return withoutComments.replace(/"(?:\\[\s\S]|[^"\\])*"|,(?=\s*[}\]])/g,
    (parts, start) => {
      if (parts !== ',') return parts;
      let previousIndex = start - 1;
      while (previousIndex >= 0 && /\s/.test(withoutComments[previousIndex])) previousIndex--;
      return previousIndex >= 0 && !'[{,:'.includes(withoutComments[previousIndex]) ? ' ' : parts;
    });
}

async function isModulePackage(target, cwd) {
  for (let dir = dirname(target); isInside(cwd, dir); dir = dirname(dir)) {
    try {
      const text = await readText(join(dir, 'package.json'));
      return text !== undefined && JSON.parse(text).type === 'module';
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (dir === cwd) break;
  }
  return false;
}

async function checkJavaScript(target, cwd) {
  const text = await readText(target);
  if (text === undefined) return;
  try {
    parseJavaScript(text, target);
  } catch (err) {
    if (err.code !== 'BABEL_PARSE_ERROR') throw err;
    if (extname(target).toLowerCase() !== '.tsx' && !(await isModulePackage(target, cwd))) {
      try {
        // Node wraps CommonJS in a function. Check that form explicitly and avoid
        // relying on ambiguous node --check module detection.
        compileFunction(text, ['exports', 'require', 'module', '__filename', '__dirname'], { filename: target });
        return;
      } catch {
        // Babel's diagnostic includes the source position.
      }
    }
    return err.message.split('\n', 1)[0].slice(0, 1500);
  }
}

export async function checkSyntax(target, cwd, signal) {
  const ext = extname(target).toLowerCase();
  const json = formatJson(target);
  if (json) {
    const text = await readText(target);
    if (text === undefined) return;
    try {
      JSON.parse(json === 'jsonc' ? stripJsonComments(text) : text);
    } catch (err) {
      return err.message;
    }
    return;
  }
  if (['.js', '.jsx', '.tsx'].includes(ext)) return checkJavaScript(target, cwd);
  let executable, args;
  if (['.mjs', '.cjs'].includes(ext)) {
    executable = process.execPath;
    args = ['--check', target];
  } else if (['.ts', '.mts', '.cts'].includes(ext)) {
    executable = process.execPath;
    args = ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e',
      'import { readFileSync } from "node:fs"; import { stripTypeScriptTypes } from "node:module"; '
      + 'stripTypeScriptTypes(readFileSync(process.argv[1], "utf8"), { mode: "transform" });', target];
  } else if (ext === '.py') {
    executable = '/usr/bin/python3';
    args = ['-I', '-S', '-B', '-c', 'import pathlib,sys; p=sys.argv[1]; compile(pathlib.Path(p).read_bytes(),p,"exec")', target];
  } else {
    return;
  }
  const result = await runCheck(executable, args, {
    cwd, signal, timeoutMs: 5_000,
    env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, TMPDIR: process.env.TMPDIR },
  });
  if (result.code !== 0) return result.error || result.output || 'The check exited with status ' + result.code;
}

export function editContext(text, input) {
  const lines = text.split(/\r?\n/);
  const pattern = (Array.isArray(input?.edits) ? input.edits : [input])
    .flatMap((e) => String(e?.oldText ?? '').split(/\r?\n/))
    .map((line) => line.trim()).filter((line) => line.length >= 3).slice(0, 20);
  const locations = [];
  for (const p of pattern) {
    for (let i = 0; i < lines.length && locations.length < 2; i++) {
      if (!locations.some((j) => Math.abs(j - i) <= 5) && lines[i].includes(p)) locations.push(i);
    }
    if (locations.length) break;
  }
  return (locations.length ? locations : [0]).map((i) => {
    const start = Math.max(i - 2, 0);
    return lines.slice(start, i + 4).map((line, n) => (start + n + 1) + ' | ' + line.slice(0, 250)).join('\n');
  }).join('\n…\n');
}

export function registerEditCycle(pi, inspect = checkSyntax) {
  let edited = false;
  let checked = false;
  let reminded = false;
  pi.on('before_agent_start', () => {
    edited = checked = reminded = false;
  });
  pi.on('turn_end', (event, ctx) => {
    const message = event.message;
    // Tools in the same turn can execute in parallel. A check started with an edit
    // may read the old file, so it does not qualify.
    const tool = event.toolResults ?? [];
    if (tool.some((r) => r.toolName === 'check_project') && tool.some((r) => EDIT_TOOLS.has(r.toolName) && !r.isError)) {
      checked = false;
    }
    if (!edited || checked || reminded || ctx.signal?.aborted ||
        message?.role !== 'assistant' || message.stopReason !== 'stop' ||
        event.toolResults?.length || message.content?.some((parts) => parts.type === 'toolCall')) return;
    reminded = true;
    pi.sendMessage({ customType: 'local-agent-check-reminder', content: CHECK_REMINDER, display: false },
      { triggerTurn: true, deliverAs: 'followUp' });
  });

  pi.on('tool_result', async (event, ctx) => {
    if (event.toolName === 'check_project' && event.details?.ran) {
      checked = true;
      return;
    }
    if (!EDIT_TOOLS.has(event.toolName)) return;
    if (!event.isError && await needsCheck(ctx.cwd, event.input?.path)) {
      edited = true;
      checked = false;
    }
    const start = event.content.map((c) => c.text ?? '').join('\n');
    const matchFailed = event.isError && event.toolName === 'edit' && /Could not find (?:the exact text|edits\[)|Found \d+ occurrences/i.test(start);
    if (event.isError && !matchFailed) return; // The existing guard handles overwrites and edits before a read.
    if (ctx.signal?.aborted) return;
    let path;
    try {
      path = await resolveProjectPath(ctx.cwd, event.input.path);
      if (!path.info.isFile()) return;
      if (matchFailed) {
        const text = await readText(path.target);
        const index = start.match(/edits\[(\d+)\]/)?.[1];
        const failure = index === undefined ? event.input : event.input.edits?.[Number(index)] ?? event.input;
        const guidance = 'Read the excerpt and match oldText exactly, including whitespace. Add context if the text occurs more than once.';
        return { content: [...event.content, { type: 'text', text: text === undefined
          ? 'Read the relevant lines with offset and limit, then use the exact text as oldText.'
          : guidance + '\n' + editContext(text, failure) }] };
      }
      const error = await inspect(path.target, path.root, ctx.signal);
      if (error) return { content: [...event.content, { type: 'text', text: 'Syntax check ' + path.rel + ' — ' + error }] };
    } catch (err) {
      if (!path || ctx.signal?.aborted) return;
      return { content: [...event.content, { type: 'text', text: 'File check failed: ' + err.message }] };
    }
  });
}

export default function (pi) {
  registerEditCycle(pi);
}
