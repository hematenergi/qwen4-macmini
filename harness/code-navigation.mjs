import { readdir } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { readText, resolveProjectPath } from './project-path.mjs';
import { parseJavaScript } from './js-parser.mjs';

const JS = /^\s*(?:(?:export|default|declare|abstract|async)\s+)*(function|class|interface|type|enum|namespace|const|let|var)\s+\*?\s*([$\w]+)/;
const PATTERNS = new Map([
  ...['.js', '.cjs', '.mjs', '.jsx', '.ts', '.cts', '.mts', '.tsx'].map((ext) => [ext, JS]),
  ['.py', /^\s*(?:async\s+)?(def|class)\s+(\w+)/],
  ['.go', /^\s*(func|type|var|const)\s+(?:\([^)]*\)\s+)?(\w+)/],
  ['.rs', /^\s*(?:pub(?:\([^)]+\))?\s+)?(?:(?:async|unsafe)\s+)*(fn|struct|enum|trait|type|mod|const|static)\s+(\w+)/],
]);
const IGNORED_DIRS = new Set(['node_modules', 'vendor', 'target', 'dist', 'build', '__pycache__']);
const FILE_LIMIT = 600;
const RESULT_LIMIT = 40;

function maskComments(text, ext) {
  const without = (match) => match.replace(/[^\r\n]/g, ' ');
  if (ext === '.py') {
    return text.replace(/"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|#[^\r\n]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/g, without);
  }
  return text.replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\\r\n])*'|\x60(?:\\.|[^\x60\\])*\x60/g, without);
}

const DECLARATION_TYPES = {
  FunctionDeclaration: 'function', ClassDeclaration: 'class', TSInterfaceDeclaration: 'interface',
  TSTypeAliasDeclaration: 'type', TSEnumDeclaration: 'enum', TSDeclareFunction: 'function',
  TSModuleDeclaration: 'namespace',
};

function jsxSymbols(text, file) {
  const symbols = [];
  const record = (id, mediaType) => {
    if (id?.type === 'Identifier') symbols.push({ name: id.name, mediaType, file, lines: id.loc.start.line });
  };
  // Walk nested declarations, including handlers inside React components.
  (function walk(simpul) {
    if (Array.isArray(simpul)) return simpul.forEach(walk);
    if (typeof simpul?.type !== 'string') return;
    if (simpul.type === 'VariableDeclaration') {
      for (const { id } of simpul.declarations) record(id, simpul.kind);
    } else if (DECLARATION_TYPES[simpul.type]) {
      record(simpul.id, DECLARATION_TYPES[simpul.type]);
    }
    for (const value of Object.values(simpul)) if (value && typeof value === 'object') walk(value);
  })(parseJavaScript(text, file).program);
  return symbols.sort((a, b) => a.lines - b.lines);
}

export function codeSymbols(text, file) {
  const ext = extname(file).toLowerCase();
  const pattern = PATTERNS.get(ext);
  if (!pattern) return [];
  if (['.jsx', '.tsx'].includes(ext)) {
    try {
      return jsxSymbols(text, file);
    } catch (err) {
      if (err.code !== 'BABEL_PARSE_ERROR') throw err;
      // Retain basic declaration navigation for files with syntax errors.
    }
  }
  return maskComments(text, ext).split(/\r?\n/).flatMap((lines, i) => {
    const result = pattern.exec(lines);
    return result ? [{ name: result[2], mediaType: result[1], file, lines: i + 1 }] : [];
  });
}

async function* listFiles(path, signal) {
  for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    signal?.throwIfAborted();
    if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
    const target = join(path, entry.name);
    if (entry.isDirectory()) yield* listFiles(target, signal);
    else if (entry.isFile() && PATTERNS.has(extname(entry.name).toLowerCase())) yield target;
  }
}

export async function navigate(cwd, path, name, signal) {
  const { root, target, info } = await resolveProjectPath(cwd, path);
  if (!info.isDirectory() && !info.isFile()) throw new Error('Choose a regular file or project directory.');
  if (name === undefined && !info.isFile()) throw new Error('Choose one file to outline.');
  if (name === undefined && !PATTERNS.has(extname(target).toLowerCase())) throw new Error('The outline tool does not support this file type.');
  if (name !== undefined && !/^[$A-Za-z_][\w$]*$/.test(name)) throw new Error('Provide a valid symbol identifier.');
  let count = 0;
  const symbols = [];
  for await (const file of info.isFile() ? [target] : listFiles(target, signal)) {
    signal?.throwIfAborted();
    if (count === FILE_LIMIT) return { symbols, truncated: true };
    count++;
    const text = await readText(file);
    if (text === undefined) continue;
    for (const result of codeSymbols(text, relative(root, file))) {
      if (name === undefined || result.name === name) symbols.push(result);
      if (symbols.length === RESULT_LIMIT) return { symbols, truncated: true };
    }
  }
  return { symbols, truncated: false };
}

export default function (pi) {
  const path = { type: 'string' };
  for (const [name, description, properties, required] of [
    ['outline_code', 'List declarations and line numbers in a JS, TS, Python, Go, or Rust file.', { path }, ['path']],
    ['find_definition', 'Find declarations by exact name in the project. Use read to verify the definition.', { path, name: { type: 'string' } }, ['name']],
  ]) {
    pi.registerTool({
      name, label: name, description, parameters: { type: 'object', properties, required },
      async execute(_id, p, signal, _update, ctx) {
        const result = await navigate(ctx.cwd, p.path ?? '.', p.name, signal);
        const list = result.symbols.map((s) => s.file + ':' + s.lines + ' ' + s.mediaType + ' ' + s.name);
        if (result.truncated) list.push('Results are capped. Narrow the path for a more complete search.');
        return { content: [{ type: 'text', text: list.join('\n') || 'No declarations found.' }], details: result };
      },
    });
  }
}
