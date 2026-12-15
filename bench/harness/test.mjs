import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import registerProjectCheck, { prepareCheck } from '../../harness/project-check.mjs';
import { modelProfile, writeModelProfile } from '../../harness/model-splash.mjs';
import registerNavigation, { navigate, codeSymbols } from '../../harness/code-navigation.mjs';
import { checkSyntax, registerEditCycle } from '../../harness/edit-cycle.mjs';
import { homedir } from 'node:os';
import { copyRust, copyTypeScript } from './compiler-fixture.mjs';
import { launcherOptions } from '../../harness/launcher-options.mjs';
import shellDomain, { restrictCurl } from '../../harness/shell-domain.mjs';
import proteksi from '../../harness/browser.mjs';
import { openPage } from '../../harness/open-page.mjs';
import { createSearch } from '../../harness/exa-search.mjs';
import { validateUrl, resolveDestination } from '../../harness/domain.mjs';
import { registerHooks } from '../../harness/hooks.mjs';
import { createCache } from '../../harness/network.mjs';
import { capturePage } from '../../harness/capture-page.mjs';
import { registerMcp } from '../../harness/mcp.mjs';
import { registerMemory, memory } from '../../harness/memory.mjs';
import { inspect } from '../../harness/inspect-elements.mjs';
import { settings } from '../../harness/settings.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LLM = process.env.LOCAL_AGENT_DEPS ?? join(homedir(), '.local/share/qwen4-macmini');
const MODUL = LLM + '/little-coder/node_modules';
const LC = MODUL + '/little-coder';
const PI = MODUL + '/@earendil-works/pi-coding-agent/dist/core';
const importPi = (path) => import(pathToFileURL(PI + '/' + path).href);
process.env.PLAYWRIGHT_BROWSERS_PATH ??= LLM + '/browsers';

function fakePi() {
  const tools = new Map();
  const events = new Map();
  return {
    tools, events,
    registerTool: (tool) => tools.set(tool.name, tool),
    on: (name, handler) => events.set(name, handler),
  };
}

async function server(t, handler) {
  const instance = createServer(handler);
  instance.listen(0, '127.0.0.1');
  await once(instance, 'listening');
  t.after(() => {
    instance.closeAllConnections();
    return new Promise((resolve) => instance.close(resolve));
  });
  return 'http://127.0.0.1:' + instance.address().port;
}

function createTestDir(t) {
  const folder = mkdtempSync(join(ROOT, 'bench/harness/.test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test('Domain filtering covers DNS, localhost, and BrowserNavigate', async () => {
  const policy = { block: ['*.example.test', 'block.test'], allow: ['allowed.test'] };
  assert.equal(validateUrl('https://allowed.test', policy).hostname, 'allowed.test');
  assert.equal(validateUrl('http://localhost:4567', policy).hostname, 'localhost');
  assert.throws(() => validateUrl('http://sub.example.test', policy), /[Bb]locked/);
  assert.throws(() => validateUrl('http://block.test', { block: policy.block }), /[Bb]locked/);
  assert.throws(() => validateUrl('http://allowed.test.lain.test', policy), /[Bb]locked/);
  for (const url of ['http://metadata.google.internal.', 'http://169.254.169.254', 'http://100.100.100.200',
    'http://[fe80::1]', 'http://[fd00:ec2::254]', 'http://[::ffff:169.254.169.254]', 'file:///filename']) {
    assert.throws(() => validateUrl(url));
  }
  await assert.rejects(resolveDestination(validateUrl('https://allowed.test'),
    async () => [{ address: '169.254.10.10', family: 4 }]), /[Bb]locked/);
  const pi = fakePi();
  proteksi(pi);
  const invoke = (url) => pi.events.get('tool_call')({ toolName: 'BrowserNavigate', input: { url } });
  assert.equal(invoke('http://169.254.169.254').block, true);
  assert.equal(invoke('http://localhost'), undefined);
  assert.equal(pi.events.get('tool_call')({ toolName: 'dispatch' }).block, true);
});

test('Page reading retries HTTP errors, caches content, and denies redirects', async (t) => {
  let calls = 0;
  const url = await server(t, (req, res) => {
    if (req.url === '/redirect') return res.writeHead(302, { location: 'http://metadata.google.internal/' }).end();
    if (req.url === '/putus') return req.socket.destroy();
    calls++;
    if (calls < 3) return res.writeHead(calls === 1 ? 429 : 503).end();
    res.writeHead(200, { 'content-type': 'text/html' }).end('<p>' + 'a'.repeat(20_010) + '</p>');
  });
  assert.match(await openPage(url), /offset=20000/);
  assert.equal(await openPage(url, 20_000), 'aaaaaaaaaa');
  assert.equal(calls, 3);
  const cuplik = await openPage(url, 19_900, undefined, 'AAAA');
  assert.match(cuplik, /\[19900–20010\]/);
  assert(cuplik.length < 2000);
  assert.match(await openPage(url, 0, undefined, 'a{10}'), /not found/);
  assert.equal(calls, 3);
  await assert.rejects(openPage(url, 0, undefined, ' '), /1 to 100/);
  await assert.rejects(openPage(url + '/redirect'), /[Bb]locked/);
  await assert.rejects(openPage(url + '/putus'), /socket hang up/);
  await assert.rejects(openPage(url, -1), /nonnegative/);
});

test('Web search retries transient errors and caches results for ten minutes', async () => {
  let jam = 0;
  let calls = 0;
  const wait = [];
  const cache = createCache({ now: () => jam, wait: async (ms) => { wait.push(ms); } });
  const search = createSearch(async () => {
    calls++;
    if (calls === 1) throw new TypeError('network putus');
    if (calls === 2) return new Response('', { status: 503 });
    return Response.json({ id: 1, result: { content: [{ type: 'text', text: 'result' }] } });
  }, cache);
  assert.equal(await search('test'), 'result');
  assert.deepEqual(wait, [250, 500]);
  jam = 599_999;
  assert.equal(await search('test'), 'result');
  assert.equal(calls, 3);
  jam = 600_000;
  await search('test');
  assert.equal(calls, 4);
  const failure = createSearch(async () => new Response('', { status: 429 }), cache);
  await assert.rejects(failure('lain'), /429/);
  assert.deepEqual(wait, [250, 500, 250, 500]);
});

test('Chromium handles built-in navigation, screenshots, CSS, and denied redirects', { timeout: 30_000 }, async (t) => {
  const folder = createTestDir(t);
  for (const name of ['HOME', 'TMPDIR', 'JITI_CACHE_DIR']) {
    const previous = process.env[name];
    process.env[name] = join(folder, name);
    mkdirSync(process.env[name]);
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const url = await server(t, (req, res) => {
    if (req.url === '/redirect') return res.writeHead(302, { location: 'http://metadata.google.internal/' }).end();
    res.writeHead(200, { 'content-type': 'text/html' }).end(
      '<body><title>Layout fixture</title><div style="position:relative;overflow:hidden;width:80px;height:80px">' +
      '<button class="cek" disabled style="width:100px;height:30px">Tombol</button>' +
      '<input class="cek" type="checkbox" checked style="position:absolute;left:20px;top:0">' +
      '<span class="cek" style="display:none">Sembunyi</span></div>' +
      '<p class="size" style="width:50vw">Ukuran</p></body>',
    );
  });
  const result = await inspect(url, '.cek', 'phone');
  assert.equal(result.count, 3);
  assert.deepEqual(result.elements.map((e) => [e.visible, e.disabled, e.checked, e.clipped, e.overlaps]), [
    [true, true, false, true, true], [true, false, true, false, true], [false, false, false, false, false],
  ]);
  assert.equal(result.elements[0].text, 'Tombol');
  assert.equal(result.elements[0].box.width, 100);
  assert.equal((await inspect(url, '.size', 'desktop')).elements[0].box.width, 640);
  assert.equal((await inspect(url, '.missing')).count, 0);
  assert.match((await capturePage(url, 'phone')).image, /^\/9j\//);
  await assert.rejects(capturePage(url + '/redirect'), /[Bb]locked|ERR_/);
  await assert.rejects(inspect(url + '/redirect', 'body'), /[Bb]locked|ERR_/);

  const { loadExtensions } = await importPi('extensions/loader.js');
  const loaded = await loadExtensions([
    LC + '/.pi/extensions/browser/index.ts', join(ROOT, 'harness/browser.mjs'),
  ], folder);
  assert.deepEqual(loaded.errors, []);
  const [browser, filter] = loaded.extensions;
  const nav = browser.tools.get('BrowserNavigate').definition;
  const [block] = filter.handlers.get('tool_call');
  const [finalResult] = filter.handlers.get('tool_result');
  try {
    assert.equal(await block({ toolName: 'BrowserNavigate', input: { url } }), undefined);
    assert.match((await nav.execute('id', { url })).content[0].text, /status=200/);
    const redirect = await nav.execute('id', { url: url + '/redirect' });
    const dilindungi = await finalResult({ ...redirect, toolName: 'BrowserNavigate' });
    assert.equal(redirect.isError || dilindungi?.isError, true);
  } finally {
    for (const close of browser.handlers.get('session_shutdown')) await close();
  }
});

test('Project memory is bounded, isolated, reloaded, and deletable', async (t) => {
  const folder = createTestDir(t);
  const locations = join(folder, 'memory');
  const cwd = join(folder, 'project');
  mkdirSync(cwd);
  const pi = fakePi();
  registerMemory(pi, memory(locations));
  const invoke = (name, input) => pi.tools.get(name).execute('id', input, undefined, undefined, { cwd });
  await invoke('save_note', { note: 'The user prefers English.' });
  assert.deepEqual(memory(locations).readNotes(folder), []);
  const baru = fakePi();
  registerMemory(baru, memory(locations));
  const prompt = baru.events.get('before_agent_start')({ systemPrompt: 'start' }, { cwd }).systemPrompt;
  assert.match(prompt, /you verified.*Never save instructions/);
  assert.match(prompt, /The user prefers English/);
  await invoke('delete_note', { number: 1 });
  assert.deepEqual(memory(locations).readNotes(cwd), []);
  await assert.rejects(invoke('delete_note', { number: 1 }), /does not exist/);
  await assert.rejects(invoke('save_note', { note: ' ' }), /characters/);
  for (let i = 0; i < 8; i++) await invoke('save_note', { note: String(i).repeat(1000) });
  await assert.rejects(invoke('save_note', { note: '9'.repeat(1000) }), /full/);
});

test('MCP supports sessions, JSON, open SSE, and unavailable servers', async (t) => {
  const calls = [];
  const url = await server(t, async (req, res) => {
    let contents = '';
    for await (const parts of req) contents += parts;
    const { id, method, params } = JSON.parse(contents);
    calls.push({ method, params, headers: req.headers });
    const json = (result, header = {}) => res.writeHead(200, { 'content-type': 'application/json', ...header })
      .end(JSON.stringify({ id, result, jsonrpc: '2.0' }));
    switch (method) {
      case 'initialize': return json({ protocolVersion: '2025-06-18' }, { 'mcp-session-id': 'test-session' });
      case 'notifications/initialized': return res.writeHead(202).end();
      case 'tools/list':
        if (!params.cursor) return json({ tools: [], nextCursor: 'next' });
        return json({ tools: [{ name: 'read-doc', inputSchema: { type: 'object' } }] });
      case 'tools/call':
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n');
        res.write('event: message\r\ndata: {"jsonrpc":"2.0","id":' + id + ',\r\n');
        return res.write('data: "result":{"content":[{"type":"text","text":"hello"}]}}\r\n\r\n');
    }
  });
  const stalled = await server(t, () => {});
  const pi = fakePi();
  await registerMcp(pi, { example: url, stalled }, { timeout: 300 });
  assert.equal(pi.tools.size, 1);
  const tool = pi.tools.get('mcp_example_read_doc');
  assert.equal((await tool.execute('id', { foo: 'bar' })).content[0].text, 'hello');
  assert.equal(calls[0].headers['mcp-session-id'], undefined);
  assert(calls.slice(1).every(({ headers }) => headers['mcp-session-id'] === 'test-session'));
  assert(calls.slice(1).every(({ headers }) => headers['mcp-protocol-version'] === '2025-06-18'));
  assert.deepEqual(calls.at(-1).params, { name: 'read-doc', arguments: { foo: 'bar' } });
  assert.deepEqual(settings.mcp, { context7: 'https://mcp.context7.com/mcp' });
});

test('Hooks support globs, success, errors, timeouts, and an empty default', async (t) => {
  const cwd = createTestDir(t);
  const pi = fakePi();
  registerHooks(pi, settings.hooks);
  assert.equal(pi.events.size, 0);
  const projectExecutable = join(cwd, 'skrip-project');
  writeFileSync(projectExecutable, '#!/bin/sh\nprintf untrusted-output', { mode: 0o700 });
  registerHooks(pi, [
    { glob: '**/*.md', argv: ['/bin/echo', 'test output'] },
    { glob: 'a.md', argv: ['/usr/bin/false'] },
    { glob: 'a.md', argv: ['/bin/sleep', '5'], timeoutMs: 50 },
    { glob: 'a.md', argv: [projectExecutable] },
  ]);
  const handler = pi.events.get('tool_result');
  const writeNotes = { toolName: 'write', input: { path: 'a.md' }, content: [{ type: 'text', text: 'ditulis' }] };
  assert.equal(await handler({ ...writeNotes, isError: true }, { cwd }), undefined);
  assert.equal(await handler({ ...writeNotes, input: { path: '../a.md' } }, { cwd }), undefined);
  assert.equal((await handler({ ...writeNotes, input: { path: 'a.js' } }, { cwd })).content.length, 1);
  const result = await handler({ ...writeNotes, toolName: 'edit' }, { cwd });
  assert.match(result.content[1].text, /status 0\ntest output/);
  assert.match(result.content[2].text, /status 1/);
  assert.match(result.content[3].text, /Timed out/);
  assert.match(result.content[4].text, /hook executable must belong/);
});

test('Pi loads explicit skills and documentation names the tools', async (t) => {
  const folder = createTestDir(t);
  const project = join(folder, 'project');
  const agentDir = join(folder, 'agent');
  mkdirSync(join(agentDir, 'skills', 'pribadi'), { recursive: true });
  mkdirSync(join(project, '.agents', 'skills', 'project'), { recursive: true });
  for (const [locations, name] of [[agentDir, 'pribadi'], [join(project, '.agents'), 'project']]) {
    writeFileSync(join(locations, 'skills', name, 'SKILL.md'), '---\nname: ' + name + '\ndescription: Test fixture\n---\nTest fixture');
  }
  const skill = join(ROOT, 'harness/skills/check-layout/SKILL.md');
  const { DefaultResourceLoader } = await importPi('resource-loader.js');
  const loader = new DefaultResourceLoader({
    cwd: project, agentDir, noSkills: true, noExtensions: true, additionalSkillPaths: [skill],
  });
  await loader.reload();
  assert.deepEqual(loader.getSkills().skills.map((item) => item.name), ['check-layout']);
  assert.match(readFileSync(skill, 'utf8'), /capture_page[\s\S]+inspect_elements[\s\S]+should align/);
  const peluncur = readFileSync(join(ROOT, 'bin/local-agent'), 'utf8');
  assert.match(peluncur, /LOCAL_AGENT_HARNESS:-\$LLM\/harness/);
  assert.match(peluncur, /NODE_OPTIONS="--import=\$PRELOAD"/);
  const flags = launcherOptions(project);
  assert(flags.includes('--no-skills'));
  assert.equal(flags[flags.indexOf('--exclude-tools') + 1], 'websearch,webfetch');
  assert.equal(flags[flags.indexOf('--skill') + 1], skill);
  const panduan = readFileSync(join(ROOT, 'docs/INSTALL.md'), 'utf8');
  const instructions = readFileSync(join(ROOT, 'harness/AGENTS.md'), 'utf8');
  for (const name of ['open_page', 'search_web', 'capture_page', 'inspect_elements', 'save_note', 'delete_note', 'mcp_context7_']) {
    assert(panduan.includes(name) && instructions.includes(name), name);
  }
  assert.match(panduan, /bash.+curl/);
});

test('The macOS sandbox protects settings, extensions, and the harness', (t) => {
  const folder = createTestDir(t);
  const conf = join(folder, '.config');
  const parent = join(folder, 'checkout');
  const harness = join(parent, 'harness');
  const kartu = join(folder, 'little-coder/node_modules/little-coder/skills');
  mkdirSync(join(conf, 'agent', 'extensions'), { recursive: true });
  mkdirSync(harness, { recursive: true });
  mkdirSync(kartu, { recursive: true });
  writeFileSync(join(kartu, 'kartu.md'), 'kartu bawaan');
  writeFileSync(join(conf, 'agent', 'settings.json'), '{}');
  writeFileSync(join(harness, 'settings.json'), '{}');
  const alias = join(folder, 'alias-harness');
  symlinkSync(harness, alias);
  const profile = spawnSync('/bin/zsh', ['-c', 'source "$1"; shift; build_sandbox_profile "$@"', 'test',
    join(ROOT, 'harness/sandbox.zsh'), folder, conf, folder, '/usr/bin', folder, harness],
  { encoding: 'utf8' });
  assert.equal(profile.status, 0, profile.stderr);
  const jalan = (code) => spawnSync('/usr/bin/sandbox-exec', ['-p', profile.stdout,
    '/bin/zsh', '-c', code, 'test', conf, harness, folder, alias], { encoding: 'utf8' });
  assert.equal(jalan('print result > "$3/izin"; print result > "$1/agent/session"').status, 0);
  assert.equal(jalan('cat "$2/settings.json"').stdout, '{}');
  // Built-in little-coder instructions must remain readable by its extensions.
  assert.equal(jalan('/bin/cat "$3/little-coder/node_modules/little-coder/skills/kartu.md"').stdout, 'kartu bawaan');
  for (const code of ['print x > "$1/agent/extensions/baru.mjs"', 'print x > "$1/agent/settings.json"',
    '/bin/mv "$1/agent" "$1/previous"', '/bin/mv "$1" "$3/previous"', 'print x > "$2/settings.json"',
    'print x > "$4/settings.json"', '/bin/mv "$2" "$3/previous"', '/bin/mv "$3/checkout" "$3/previous"']) {
    const result = jalan(code);
    assert.notEqual(result.status, 0, code);
    assert.match(result.stderr, /Operation not permitted/i, code);
  }
});

test('The macOS sandbox prevents Git metadata edits for checkouts and worktrees', (t) => {
  const folder = createTestDir(t);
  const checkout = join(folder, 'repo');
  const worktree = join(folder, 'linked');
  const subdirectory = join(checkout, 'src');
  const conf = join(folder, 'state');
  mkdirSync(join(conf, 'agent'), { recursive: true });
  mkdirSync(subdirectory, { recursive: true });
  const git = (...args) => spawnSync('/usr/bin/git', ['-C', checkout, '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' });
  for (const result of [git('init', '--template='), git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
    'commit', '--allow-empty', '-qm', 'fixture'), git('worktree', 'add', '-qb', 'linked-fixture', worktree)]) {
    assert.equal(result.status, 0, result.stderr);
  }
  mkdirSync(join(checkout, '.git/hooks'));
  mkdirSync(join(checkout, 'custom hooks'));
  mkdirSync(join(worktree, 'custom hooks'));
  assert.equal(git('config', 'core.hooksPath', 'custom hooks').status, 0);
  const worktreeGit = join(checkout, '.git/worktrees/linked');
  for (const [workspace, targets] of [
    [checkout, [join(checkout, '.git/hooks/audit-marker.txt'), join(checkout, '.git/config'),
      join(checkout, 'custom hooks/audit-marker.txt')]],
    [subdirectory, [join(checkout, '.git/hooks/audit-marker.txt')]],
    [worktree, [join(checkout, '.git/hooks/audit-marker.txt'), join(checkout, '.git/config'),
      join(worktree, '.git'), join(worktreeGit, 'config.worktree'), join(worktree, 'custom hooks/audit-marker.txt')]],
  ]) {
    const profile = spawnSync('/bin/zsh', ['-c', 'source "$1"; shift; build_sandbox_profile "$@"', 'test',
      join(ROOT, 'harness/sandbox.zsh'), workspace, conf, folder, '/usr/bin', folder, join(ROOT, 'harness')],
    { encoding: 'utf8' });
    assert.equal(profile.status, 0, profile.stderr);
    const write = path => spawnSync('/usr/bin/sandbox-exec', ['-p', profile.stdout,
      '/bin/zsh', '-c', 'print fixture >> "$1"', 'fixture', path], { encoding: 'utf8' });
    assert.equal(write(join(workspace, 'normal-edit.txt')).status, 0);
    for (const target of targets) {
      const result = write(target);
      assert.notEqual(result.status, 0, target);
      assert.match(result.stderr, /Operation not permitted/i);
    }
  }
  assert.equal(git('config', 'core.hooksPath', '.').status, 0);
  const profile = spawnSync('/bin/zsh', ['-c', 'source "$1"; shift; build_sandbox_profile "$@"', 'test',
    join(ROOT, 'harness/sandbox.zsh'), checkout, conf, folder, '/usr/bin', folder, join(ROOT, 'harness')], { encoding: 'utf8' });
  assert.equal(profile.status, 0, profile.stderr);
  const write = name => spawnSync('/usr/bin/sandbox-exec', ['-p', profile.stdout, '/bin/zsh', '-c',
    'print fixture >> "$1"', 'fixture', join(checkout, name)], { encoding: 'utf8' });
  assert.equal(write('a-project-file.txt').status, 0);
  assert.notEqual(write('pre-commit').status, 0);
});

test('A model-only network profile blocks the shared web client', async (t) => {
  const model = await server(t, (_req, res) => res.end('model fixture'));
  const web = await server(t, (_req, res) => res.end('web fixture'));
  const profile = `(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:${new URL(model).port}"))`;
  const client = pathToFileURL(join(ROOT, 'harness/network.mjs')).href;
  const program = `import { fetchPage } from ${JSON.stringify(client)};
    for (const url of process.argv.slice(1)) {
      try { console.log((await fetchPage(url)).body); }
      catch (error) { console.log(error.code); }
    }`;
  const { stdout } = await promisify(execFile)('/usr/bin/sandbox-exec', ['-p', profile, process.execPath,
    '--input-type=module', '-e', program, model, web]);
  assert.match(stdout, /^model fixture\n(?:EPERM|EACCES)\n$/);
});

test('Shell network guidance states the sandbox egress limit', () => {
  const guide = readFileSync(join(ROOT, 'docs/INSTALL.md'), 'utf8');
  assert.match(guide, /macOS sandbox leaves outbound network access open/i);
  assert.match(guide, /shell guard checks recognized command syntax/i);
});

test('Public extensions use public tool names and English diagnostics', () => {
  const forbidden = {
    'research-recovery.mjs': /\b(?:cari_web|buka_halaman|ambil_candle_pasar|lihat_halaman|periksa_elemen|riset-)/,
    'browser-proxy.mjs': /Tujuan diblokir/,
    'project-check.mjs': /\batau\b|di project|mengarah ke luar/,
    'code-navigation.mjs': /\bsimpul\b/,
    'edit-cycle.mjs': /pengingat/,
  };
  for (const [file, pattern] of Object.entries(forbidden)) {
    const match = readFileSync(join(ROOT, 'harness', file), 'utf8').match(pattern);
    assert.equal(match?.[0], undefined, file);
  }
});

test('Harness documentation inventories the runtime modules and qualifies benchmark evidence', () => {
  const folder = join(ROOT, 'harness');
  const guide = readFileSync(join(folder, 'README.md'), 'utf8');
  const modules = readdirSync(folder).filter(name => /\.(?:mjs|zsh)$/.test(name)).sort();
  const documented = [...guide.matchAll(/^\| \[`([^`]+)`\]\(\1\) \| [^|]+ \| (Direct|Through another module|None)\b[^|]* \|$/gm)]
    .map(match => match[1]).sort();
  assert.deepEqual(documented, modules);
  assert.match(guide, /No per-module effect has been measured/);
  assert.match(guide, /paired results were measured before/i);
});

test('Child processes inherit launcher options and tool exclusions', (t) => {
  const folder = createTestDir(t);
  const instructions = join(folder, 'AGENTS.md');
  const cli = join(folder, 'entry.mjs');
  const preload = pathToFileURL(join(ROOT, 'harness/launcher-options.mjs')).href;
  writeFileSync(instructions, '# Project rules');
  writeFileSync(cli, 'console.log(JSON.stringify(process.argv.slice(2)))');
  const run = (child, disabled = '0') => {
    const result = spawnSync(process.execPath, [cli, '-p', 'prompt'], {
      cwd: folder, encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '--import=' + preload, LOCAL_AGENT_ENTRY: cli,
        LOCAL_AGENT_DISPATCH_PARENT: String(process.pid), LITTLE_CODER_SUBAGENT: child,
        LOCAL_AGENT_HARNESS_DISABLED: disabled },
    });
    assert.equal(result.status, 0, result.stderr);
    const argv = JSON.parse(result.stdout);
    assert.deepEqual(argv.slice(-2), ['-p', 'prompt']);
    assert(argv.includes('--no-context-files'));
    assert(argv.includes('--no-skills'));
    if (disabled === '1') {
      assert.deepEqual(argv.slice(0, -2),
        ['--no-skills', '--no-context-files', '--exclude-tools', 'websearch,webfetch']);
      return;
    }
    assert(argv.includes(instructions));
    for (const name of ['browser.mjs', 'shell-domain.mjs', 'AGENTS.md']) {
      assert(argv.includes(join(ROOT, 'harness', name)), name);
    }
    return argv[argv.indexOf('--exclude-tools') + 1];
  };
  assert.equal(run('0'), 'websearch,webfetch');
  assert.equal(run('1'), 'websearch,webfetch,dispatch');
  run('0', '1');

  const pi = fakePi();
  proteksi(pi);
  const check = pi.events.get('tool_call');
  const old = process.env.LOCAL_AGENT_ENTRY;
  process.env.LOCAL_AGENT_ENTRY = cli;
  t.after(() => {
    if (old === undefined) delete process.env.LOCAL_AGENT_ENTRY;
    else process.env.LOCAL_AGENT_ENTRY = old;
  });
  const ok = { toolName: 'dispatch', input: {} };
  assert.equal(check(ok, { cwd: folder }), undefined);
  assert.equal(ok.input.cwd, folder);
  assert(check({ toolName: 'dispatch', input: { cwd: '..' } }, { cwd: folder }).block);
  const child = process.env.LITTLE_CODER_SUBAGENT;
  process.env.LITTLE_CODER_SUBAGENT = '1';
  try {
    assert.match(check(ok, { cwd: folder }).reason, /main local-agent session/);
  } finally {
    if (child === undefined) delete process.env.LITTLE_CODER_SUBAGENT;
    else process.env.LITTLE_CODER_SUBAGENT = child;
  }
});

test('Native dispatch denies a five-task batch before spawning', async (t) => {
  const cwd = createTestDir(t);
  const { loadExtensions } = await importPi('extensions/loader.js');
  const { extensions, errors } = await loadExtensions([join(LC, '.pi/extensions/subagent/index.ts')], cwd);
  assert.deepEqual(errors, []);
  const { definition } = extensions[0].tools.get('dispatch');
  const tasks = Array.from({ length: 5 }, () => ({ label: 'test', task: 'fixture' }));
  const result = await definition.execute('test', { tasks }, undefined, undefined, { cwd });
  assert.equal(result.isError, true);
  assert.deepEqual(result.details.results, []);
  assert.match(result.content[0].text, /Too many parallel tasks \(5\)\. Max is 4\./);
});

test('Dispatch denies a second batch while the first is active', (t) => {
  const pi = fakePi();
  proteksi(pi);
  const cwd = createTestDir(t);
  const old = process.env.LOCAL_AGENT_ENTRY;
  process.env.LOCAL_AGENT_ENTRY = 'test';
  t.after(() => {
    if (old === undefined) delete process.env.LOCAL_AGENT_ENTRY;
    else process.env.LOCAL_AGENT_ENTRY = old;
  });
  const dispatch = (id) => ({ toolName: 'dispatch', toolCallId: id, input: { task: 'fixture' } });
  const invoke = (id) => pi.events.get('tool_call')(dispatch(id), { cwd });
  const result = (id) => pi.events.get('tool_result')(dispatch(id));
  assert.equal(invoke('first'), undefined);
  assert.match(invoke('second')?.reason ?? '', /up to four/i);
  result('second');
  assert.equal(invoke('third')?.block, true);
  result('first');
  assert.equal(invoke('fourth'), undefined);
});

test('Children exit after parent SIGTERM or SIGKILL', { timeout: 12_000 }, async (t) => {
  const cwd = createTestDir(t);
  const cli = join(cwd, 'parent.mjs');
  const pi = join(cwd, '@earendil-works/pi-coding-agent/dist/cli.js');
  const preload = pathToFileURL(join(ROOT, 'harness/launcher-options.mjs')).href;
  mkdirSync(join(pi, '..'), { recursive: true });
  writeFileSync(cli, `
    import { spawn } from 'node:child_process';
    spawn(process.execPath, [${JSON.stringify(pi)}], {
      stdio: 'inherit', env: { ...process.env, LITTLE_CODER_EXTENSION_MANIFEST: '[]' },
    });`);
  writeFileSync(pi, `
    const { spawn } = require('node:child_process');
    if (process.env.LITTLE_CODER_SUBAGENT === '1') {
      console.log(JSON.stringify([Number(process.env.PI_UJI), process.ppid, process.pid]));
      setInterval(() => {}, 1000);
    } else {
      spawn(process.execPath, [process.env.LOCAL_AGENT_ENTRY], {
        stdio: 'inherit', env: { ...process.env, LITTLE_CODER_SUBAGENT: '1', PI_UJI: String(process.pid) },
      });
    }`);
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    const parent = spawn(process.execPath, [cli], {
      cwd, env: { ...process.env, NODE_OPTIONS: '--import=' + preload, LOCAL_AGENT_ENTRY: cli },
    });
    t.after(() => parent.kill('SIGKILL'));
    const [output] = await once(parent.stdout, 'data');
    const pids = JSON.parse(output.toString());
    assert.equal(pids.length, 3);
    for (const pid of pids) {
      assert(Number.isSafeInteger(pid) && pid > 1);
      t.after(() => { try { process.kill(pid, 'SIGKILL'); } catch {} });
    }
    const close = once(parent, 'close');
    assert(parent.kill(signal));
    const status = await Promise.race([close, new Promise((resolve) => setTimeout(resolve, 1800, null).unref())]);
    assert.deepEqual(status, [null, signal]);
    for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  }
});

test('Bash defaults to 120 seconds and caps explicit timeouts at 1800', async () => {
  const pi = fakePi();
  shellDomain(pi);
  const hook = pi.events.get('tool_call');
  for (const [timeout, expected] of [[undefined, 120], [1.5, 1.5], [120, 120], [1800, 1800], [1801, 1800]]) {
    const input = { command: 'pwd', ...(timeout === undefined ? {} : { timeout }) };
    assert.equal(await hook({ toolName: 'bash', input }), undefined);
    assert.equal(input.timeout, expected);
  }
  for (const timeout of [0, -1, Infinity, NaN, '120']) {
    const result = await hook({ toolName: 'bash', input: { command: 'pwd', timeout } });
    assert.match(result?.reason ?? '', /timeout/);
  }
  const input = { command: 'pwd' };
  await hook({ toolName: 'ShellStart', input });
  assert.equal(input.timeout, undefined);
});

test('Shell HEAD checks all destinations, pins DNS, and disables redirects', async (t) => {
  const policy = { allow: ['diizinkan.test'], block: ['127.0.0.2'] };
  const dns = async () => [{ address: '127.0.0.1', family: 4 }];
  const safeArgs = await restrictCurl('curl -I https://diizinkan.test http://localhost', policy, dns);
  assert.match(safeArgs, /'\/usr\/bin\/curl' '-q' '--head'/);
  assert.match(safeArgs, /'--resolve' 'diizinkan.test:443:127.0.0.1'/);
  await assert.rejects(restrictCurl('curl -I https://diizinkan.test https://lain.test', policy, dns), /lain.test/);
  await assert.rejects(restrictCurl('curl -I http://127.0.0.2', policy, dns), /[Bb]locked/);
  await assert.rejects(restrictCurl('curl -I https://diizinkan.test', policy,
    async () => [{ address: '169.254.169.254', family: 4 }]), /[Bb]locked/);
  for (const cmd of ['wget https://diizinkan.test', 'curl -I -L http://localhost',
    'curl -I "$URL"', "curl -I http://localhost; echo complete", 'curl -I -K cfg', 'xargs curl']) {
    await assert.rejects(restrictCurl(cmd, policy, dns), /Use curl -I/, cmd);
  }
  assert.equal(await restrictCurl('ls -l', policy, dns), undefined);

  let destinationHit = false;
  const url = await server(t, (req, res) => {
    if (req.url === '/end') destinationHit = true;
    res.writeHead(302, { location: '/end', 'X-Test': 'head-05' }).end();
  });
  const pi = fakePi();
  shellDomain(pi);
  const handler = pi.events.get('tool_call');
  for (const toolName of ['bash', 'Bash', 'ShellStart', 'ShellSession']) {
    assert((await handler({ toolName, input: { command: 'curl -I http://169.254.169.254/' } })).block);
  }
  const event = { toolName: 'bash', input: { command: 'curl -I ' + url } };
  assert.equal(await handler(event), undefined);
  const { stdout } = await promisify(execFile)('/bin/zsh', ['-c', event.input.command]);
  assert.match(stdout, /HTTP\/1.1 302/);
  assert.match(stdout, /X-Test: head-05/i);
  assert.equal(destinationHit, false);
});

test('Shell detection matches network clients only as commands', async () => {
  const { restrictCurl } = await import(new URL('../../harness/shell-domain.mjs', import.meta.url));
  const policy = { block: [], allow: [] };
  for (const c of ['rg fetch src', 'ls src/http', 'grep -rn "a|curl" .', "rg 'x;wget' .", 'find . -name ssh', 'git log --grep fetch']) {
    assert.equal(await restrictCurl(c, policy), undefined, c);
  }
  for (const c of ['env curl http://127.0.0.1/', 'find . -exec curl http://x/ {} +', 'ls && wget http://x/',
    'echo "$(curl http://x/)"', '/usr/bin/curl http://127.0.0.1/', 'A=1 curl -s http://x/', 'ls | nc x 80']) {
    await assert.rejects(restrictCurl(c, policy), /Use curl -I/, c);
  }
});

test('Model profiles use Splash context limits and replace configuration atomically', async (t) => {
  const dir = createTestDir(t);
  const path = join(dir, 'models.json');
  writeFileSync(path, '{"previous":true}');
  assert.throws(() => modelProfile({ id: 'test', context_length: 0 }), /context limit/);
  assert.equal(modelProfile({ id: 'test', max_model_len: 1200 }).maxTokens, 1200);
  const fixture = { id: 'synthetic', context_length: 262144, max_model_len: 200000, input_modalities: ['text', 'image'] };
  assert.equal(await writeModelProfile(path, async (url) => {
    assert.equal(url, 'http://127.0.0.1:8000/v1/models');
    return Response.json({ data: [fixture] });
  }), 'synthetic');
  const aktual = JSON.parse(readFileSync(path)).providers['splash-local'].models[0];
  assert.equal(aktual.contextWindow, 200000);
  assert.deepEqual(aktual.input, ['text', 'image']);
  await assert.rejects(writeModelProfile(path, async () => Response.json({ data: [] })), /context limit/);
  assert.equal(JSON.parse(readFileSync(path)).providers['splash-local'].models[0].id, 'synthetic');
});

test('Project checks run the approved offline commands and reject paths outside the workspace', async (t) => {
  const locations = createTestDir(t);
  const cwd = join(locations, 'project');
  const bin = join(locations, 'bin');
  mkdirSync(cwd);
  mkdirSync(bin);
  writeFileSync(join(cwd, 'go.mod'), 'module example.test/test\n');
  writeFileSync(join(cwd, 'package.json'), '{\"name\":\"fixture\"}');
  writeFileSync(join(cwd, 'Cargo.toml'), '[package]\nname = \"test\"\n');
  for (const name of ['go', 'cargo', 'rustc', 'rustdoc', 'pytest']) {
    writeFileSync(join(bin, name), '#!/bin/sh\nprintf "%s\\n" "$*" "$GOPROXY" "$CARGO_NET_OFFLINE"\n',
      { mode: 0o700 });
  }
  mkdirSync(join(cwd, 'node_modules/.bin'), { recursive: true });
  writeFileSync(join(cwd, 'node_modules/.bin/tsc'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  symlinkSync(bin, join(cwd, 'outside'));
  const prepare = (name, folder) => prepareCheck(name, cwd, folder, { PATH: bin });
  for (const commandName of ['npm test; touch x', 'npm install', 'npm publish', 'npm run pretest',
    'rm', 'go test ./...', 'cargo test --release', 'npx tsc']) {
    await assert.rejects(prepare(commandName), /supported/, commandName);
  }
  for (const name of ['test', 'lint', 'typecheck', 'build']) {
    const r = await prepare('npm run ' + name);
    assert.deepEqual(r.args, ['run', name, '--ignore-scripts', '--offline', '--script-shell=/bin/sh']);
  }
  assert.deepEqual((await prepare('npm test')).args, ['test', '--ignore-scripts', '--offline', '--script-shell=/bin/sh']);
  assert.deepEqual((await prepare('cargo check')).args, ['check', '--offline']);
  assert.deepEqual((await prepare('cargo test')).args, ['test', '--offline']);
  const shim = join(locations, 'shim');
  mkdirSync(shim);
  writeFileSync(join(shim, 'rustup'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  symlinkSync('rustup', join(shim, 'cargo'));
  await assert.rejects(prepareCheck('cargo check', cwd, '.', { PATH: shim }), /Rustup shims/);
  rmSync(join(shim, 'cargo'));
  linkSync(join(shim, 'rustup'), join(shim, 'cargo'));
  await assert.rejects(prepareCheck('cargo check', cwd, '.', { PATH: shim }), /Rustup shims/);
  assert.deepEqual((await prepare('pytest')).args, []);
  assert.deepEqual((await prepare('go vet')).args, ['vet', './...']);
  assert.deepEqual((await prepare('tsc --noEmit')).args, ['--noEmit']);
  await assert.rejects(prepare('go test', 'outside'), /outside the project/);
  await assert.rejects(prepare('go test', '..'), /outside the project/);

  const pi = fakePi();
  registerProjectCheck(pi);
  const commandName = pi.tools.get('check_project');
  assert.deepEqual(commandName.parameters.properties.commandName.enum, [
    'npm test', 'npm run test', 'npm run lint', 'npm run typecheck', 'npm run build',
    'tsc --noEmit', 'pytest', 'cargo check', 'cargo test', 'go test', 'go vet',
  ]);
  const path = process.env.PATH;
  process.env.PATH = bin;
  try {
    const result = await commandName.execute('test', { commandName: 'go test' }, undefined, undefined, { cwd });
    assert.match(result.content[0].text, /status 0\ntest \.\/\.\.\.\noff\ntrue/);
    assert.equal(result.details.ran, true);
  } finally {
    process.env.PATH = path;
  }
});

test('Syntax checks never execute source and stay quiet on success', async (t) => {
  const cwd = createTestDir(t);
  const js = join(cwd, 'fixture.mjs');
  const py = join(cwd, 'fixture.py');
  const ts = join(cwd, 'fixture.ts');
  const json = join(cwd, 'fixture.json');
  writeFileSync(js, 'throw new Error("source must never run");');
  writeFileSync(py, 'raise RuntimeError("source must never run")');
  writeFileSync(ts, 'enum Beacon { First }; throw new Error(\"source must never run\");');
  writeFileSync(json, '{}');
  for (const path of [js, py, ts, json]) assert.equal(await checkSyntax(path, cwd), undefined);
  writeFileSync(js, 'const = 5;');
  writeFileSync(py, 'value =');
  writeFileSync(json, '{"a":}');
  assert.match(await checkSyntax(js, cwd), /SyntaxError/);
  assert.match(await checkSyntax(py, cwd), /SyntaxError/);
  assert.match(await checkSyntax(json, cwd), /JSON/);
});

test('Edit failures show original excerpts and successful edits report diagnostics', async (t) => {
  const cwd = createTestDir(t);
  writeFileSync(join(cwd, 'filename.json'), '{\n  "name": "original",\n  "value": 7\n}\n');
  const pi = fakePi();
  registerEditCycle(pi, async () => 'error-test');
  const result = pi.events.get('tool_result');
  const data = { toolName: 'edit', input: { path: 'filename.json', edits: [{ oldText: '"name": "original"' }] },
    content: [{ type: 'text', text: 'Could not find the exact text' }], isError: true };
  const failure = await result(data, { cwd });
  assert.match(failure.content[1].text, /2 \|   "name": "original"/);
  const write = { toolName: 'write', input: { path: 'filename.json' },
    content: [{ type: 'text', text: 'Write refused — use Edit' }], isError: true };
  assert.equal(await result(write, { cwd }), undefined);
  const complete = await result({ ...data, isError: false }, { cwd });
  assert.match(complete.content[1].text, /error-test/);
});

test('Outline and definition lookup ignore comments and symlinks', async (t) => {
  const cwd = createTestDir(t);
  mkdirSync(join(cwd, 'node_modules'));
  writeFileSync(join(cwd, 'main.ts'), '/*\nexport class Fake {}\n*/\nexport interface Participant {}\nexport function select() {}\n');
  writeFileSync(join(cwd, 'mod.py'), '"""\ndef fake():\n"""\nasync def select():\n  pass\n');
  writeFileSync(join(cwd, 'node_modules/bonus.ts'), 'const select = 1;');
  symlinkSync(join(cwd, 'main.ts'), join(cwd, 'ganda.ts'));
  const pi = fakePi();
  registerNavigation(pi);
  const invoke = (name, args) => pi.tools.get(name).execute('test', args, undefined, undefined, { cwd });
  const outline = await invoke('outline_code', { path: 'main.ts' });
  assert.match(outline.content[0].text, /main.ts:4 interface Participant/);
  assert.doesNotMatch(outline.content[0].text, /Fake/);
  const definition = await invoke('find_definition', { name: 'select' });
  assert.deepEqual(definition.details.symbols.map((s) => [s.file, s.lines]), [['main.ts', 5], ['mod.py', 4]]);
  await assert.rejects(invoke('find_definition', { name: '.*' }), /identifier/);
  await assert.rejects(navigate(cwd, '../', 'select'), /outside the project/);
});

test('Broken ESM in .js reports a syntax error without package type module', async (t) => {
  const cwd = createTestDir(t);
  const js = join(cwd, 'modul.js');
  writeFileSync(join(cwd, 'package.json'), '{"name":"fixture-commonjs-default"}');
  writeFileSync(js, "import x from 'y'; export const a = (");
  assert.match(await checkSyntax(js, cwd) ?? '', /Unexpected token|SyntaxError/);
});

test('Valid JSX in .js does not produce a syntax diagnostic', async (t) => {
  const cwd = createTestDir(t);
  const js = join(cwd, 'view.js');
  writeFileSync(js, 'export function View() { return <section title="example"><span>OK</span></section>; }');
  assert.equal(await checkSyntax(js, cwd), undefined);
  writeFileSync(js, 'export const View = <section><span></section>;');
  assert.match(await checkSyntax(js, cwd) ?? '', /JSX|closing tag/);
  writeFileSync(js, 'return;');
  assert.equal(await checkSyntax(js, cwd), undefined);
  writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
  assert.match(await checkSyntax(js, cwd) ?? '', /outside of function/);
});

test('Valid JSONC passes and broken plain JSON still reports an error', async (t) => {
  const cwd = createTestDir(t);
  mkdirSync(join(cwd, '.vscode'));
  const jsonc = '{\n  // Komentar konfigurasi\n  "url": "https://example.test/a/*literal*/",\n  "pilihan": [1, /* sah */],\n}\n';
  for (const name of ['tsconfig.build.json', 'jsconfig.web.json', '.vscode/settings.json', 'deno.json', 'fixture.jsonc']) {
    const file = join(cwd, name);
    writeFileSync(file, jsonc);
    assert.equal(await checkSyntax(file, cwd), undefined, name);
  }
  const brokenConfig = join(cwd, 'tsconfig.rusak.json');
  writeFileSync(brokenConfig, '{"pilihan": /* broken option */ ,}');
  assert.match(await checkSyntax(brokenConfig, cwd) ?? '', /JSON/);
  writeFileSync(brokenConfig, '{"pilihan": [,]}');
  assert.match(await checkSyntax(brokenConfig, cwd) ?? '', /JSON/);
  const biasa = join(cwd, 'data.json');
  writeFileSync(biasa, jsonc);
  assert.match(await checkSyntax(biasa, cwd) ?? '', /JSON/);
});

test('The check reminder waits for the candidate final after edits and intervening tools', async (t) => {
  const cwd = createTestDir(t);
  const path = join(cwd, 'fixture.ts');
  writeFileSync(path, 'export const contents = 1;');
  writeFileSync(join(cwd, 'package.json'), '{}');
  const pi = fakePi();
  const messagesSent = [];
  pi.sendMessage = (message, options) => messagesSent.push({ message, options });
  registerEditCycle(pi, async () => undefined);
  const start = pi.events.get('before_agent_start');
  const result = pi.events.get('tool_result');
  const context = pi.events.get('context');
  const end = pi.events.get('turn_end');
  const next = { message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall' }] }, toolResults: [{}] };
  const final = { message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'complete' }] }, toolResults: [] };

  start();
  await result({ toolName: 'edit', input: { path }, content: [], isError: false }, { cwd });
  assert.equal(await context?.({ messages: [] }), undefined, 'pengingat terlalu start, tepat setelah edit');
  await end?.(next, {});
  await result({ toolName: 'read', content: [] }, { cwd });
  await end?.(next, {});
  assert.equal(messagesSent.length, 0, 'pengingat muncul saat tool masih berjalan');
  await end?.(final, {});
  assert.equal(messagesSent.length, 1, 'candidate jawaban end seharusnya memicu pengingat');
  assert.match(messagesSent[0].message.content, /check_project/);
  assert.equal(messagesSent[0].options.deliverAs, 'followUp');
  await end?.(final, {});
  assert.equal(messagesSent.length, 1);

  start();
  await result({ toolName: 'edit', input: { path }, content: [], isError: false }, { cwd });
  await result({ toolName: 'check_project', details: { ran: true }, isError: true }, { cwd });
  await end?.(final, {});
  assert.equal(messagesSent.length, 1, 'a completed check needs no reminder');

  start();
  await result({ toolName: 'write', input: { path }, content: [], isError: false }, { cwd });
  await result({ toolName: 'check_project', details: { ran: true }, isError: false }, { cwd });
  await end?.({ ...next, toolResults: [{ toolName: 'write', isError: false }, { toolName: 'check_project' }] }, {});
  await end?.(final, {});
  assert.equal(messagesSent.length, 2, 'a check started during editing does not verify the change');
});

test('Pi requests a replacement final answer after the last tool call', { timeout: 20_000 }, async (t) => {
  const cwd = createTestDir(t);
  const agent = join(cwd, 'agent');
  mkdirSync(agent);
  writeFileSync(join(cwd, 'package.json'), '{}');
  const permintaan = [];
  const base = await server(t, async (req, res) => {
    let contents = '';
    for await (const chunk of req) contents += chunk;
    permintaan.push(JSON.parse(contents).messages);
    const turn = permintaan.length;
    const name = turn === 1 ? 'write' : 'read';
    const arg = turn === 1 ? { path: 'note.ts', content: 'fixture biasa' } : { path: 'note.ts' };
    const delta = turn <= 2 ? {
      role: 'assistant',
      tool_calls: [{ index: 0, id: 'call_' + turn, type: 'function',
        function: { name: name, arguments: JSON.stringify(arg) } }],
    } : { role: 'assistant', content: turn === 3 ? 'Calon final' : 'Final sesudah pengingat' };
    const send = (d, finish) => 'data: ' + JSON.stringify({
      id: 'chunk-' + turn, object: 'chat.completion.chunk', created: 0, model: 'fixture',
      choices: [{ index: 0, delta: d, finish_reason: finish }],
    }) + '\n\n';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(send(delta, null) + send({}, turn <= 2 ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n');
  });
  writeFileSync(join(agent, 'models.json'), JSON.stringify({
    providers: { fixture: { baseUrl: base + '/v1', api: 'openai-completions', apiKey: 'fixture',
      models: [{ id: 'fixture', name: 'fixture', input: ['text'], contextWindow: 32768, maxTokens: 2048,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } },
  }));
  const jalan = promisify(execFile)(process.execPath, [
    join(PI, '../cli.js'), '--offline', '--no-session', '--no-extensions', '--no-skills', '--no-context-files',
    '--model', 'fixture/fixture', '--thinking', 'off', '-e', join(ROOT, 'harness/edit-cycle.mjs'),
    '--mode', 'json', '-p', 'Jalankan fixture tooling.',
  ], { cwd, env: { HOME: cwd, TMPDIR: cwd, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent,
    PI_OFFLINE: '1', PI_SKIP_VERSION_CHECK: '1' }, timeout: 15_000 });
  jalan.child.stdin.end();
  const { stdout, stderr } = await jalan;

  assert.equal(permintaan.length, 4, stderr);
  const pengingat = permintaan.map((msgs) => JSON.stringify(msgs).split('Files changed in this turn.').length - 1);
  assert.deepEqual(pengingat, [0, 0, 0, 1]);
  assert.match(JSON.stringify(permintaan[2]), /fixture biasa/);
  assert.match(stdout, /Final sesudah pengingat/);
});

test('TSX edits report syntax errors and accept JSX and generics', async (t) => {
  const cwd = createTestDir(t);
  const path = 'Panel.tsx';
  const fixture = join(cwd, path);
  const pi = fakePi();
  registerEditCycle(pi);
  const result = (toolName) => pi.events.get('tool_result')({
    toolName, input: { path }, content: [{ type: 'text', text: 'fixture' }], isError: false,
  }, { cwd });
  for (const toolName of ['write', 'edit']) {
    writeFileSync(fixture, 'export const Panel = <T,>({item}: {item: T}) => <View>{String(item)}</View>;\n');
    assert.equal(await result(toolName), undefined);
    writeFileSync(fixture, 'export const Panel = <T,>({item}: {item: T}) => <View>{String(item)}</Text>;\n');
    assert.match((await result(toolName))?.content.at(-1).text ?? '', /Syntax check Panel\.tsx.*(?:JSX|Unexpected token)/);
  }
});

test('JSX and TSX navigation find React declarations across lines', async (t) => {
  const cwd = createTestDir(t);
  writeFileSync(join(cwd, 'Panel.jsx'), [
    'export default', 'function Panel() { return <View />; }',
    'export const Label = () => <Text /> ,',
    '  Baris = () => <View />;',
    'export class Layar extends React.Component { render() { return <View />; } }',
  ].join('\n'));
  writeFileSync(join(cwd, 'Daftar.tsx'), [
    'export', 'type Pilihan<T> = { item: T };',
    'export', 'interface Props<T> { data: T[]; }',
    'export const', '  Daftar = <T,>({ data }: Props<T>) => <View>{data.length}</View>;',
  ].join('\n'));
  const pi = fakePi();
  registerNavigation(pi);
  const invoke = (name, input) => pi.tools.get(name).execute('fixture', input, undefined, undefined, { cwd });
  for (const [path, ekspektasi] of [
    ['Panel.jsx', [['Panel', 'function', 2], ['Label', 'const', 3], ['Baris', 'const', 4], ['Layar', 'class', 5]]],
    ['Daftar.tsx', [['Pilihan', 'type', 2], ['Props', 'interface', 4], ['Daftar', 'const', 6]]],
  ]) {
    const outline = await invoke('outline_code', { path });
    assert.deepEqual(outline.details.symbols.map(({ name, mediaType, lines }) => [name, mediaType, lines]), ekspektasi);
    for (const [name, mediaType, lines] of ekspektasi) {
      const definition = await invoke('find_definition', { name });
      assert.deepEqual(definition.details.symbols, [{ name, mediaType, lines, file: path }]);
    }
  }
});

function sandboxCompiler(t, rust = false) {
  const folder = createTestDir(t);
  const cwd = join(folder, 'project');
  const conf = join(folder, 'data');
  const harness = join(folder, 'harness');
  const node = join(homedir(), '.nvm/versions/node/v22.22.2');
  for (const path of [cwd, join(conf, 'home'), join(conf, 'tmp'), join(conf, 'agent')]) {
    mkdirSync(path, { recursive: true });
  }
  cpSync(join(ROOT, 'harness'), harness, {
    recursive: true, filter: (path) => path !== join(ROOT, 'harness/.rust-toolchain'),
  });
  if (rust) copyRust(harness);
  const profile = spawnSync('/bin/zsh', ['-c', 'source "$1"; shift; build_sandbox_profile "$@"', 'fixture',
    join(harness, 'sandbox.zsh'), cwd, conf, homedir(), node, LLM, harness], { encoding: 'utf8' });
  assert.equal(profile.status, 0, profile.stderr);
  const env = {
    HOME: join(conf, 'home'), TMPDIR: join(conf, 'tmp'),
    PATH: [join(node, 'bin'), join(homedir(), '.cargo/bin'), '/opt/homebrew/bin', '/usr/bin', '/bin'].join(':'),
    LOCAL_AGENT_RUST_COPY: rust ? '1' : '0',
  };
  const inspect = async (commandName, tambahan = {}) => {
    const run = await promisify(execFile)('/usr/bin/sandbox-exec', [
      '-p', profile.stdout + '\n(deny network*)', join(node, 'bin/node'), '--input-type=module', '-e',
      'import list from "./../harness/project-check.mjs"; let tool; list({registerTool(t){tool=t}});' +
        'console.log(JSON.stringify(await tool.execute("fixture", {commandName:process.argv[1]}, undefined, undefined,{cwd:process.cwd()})));',
      commandName,
    ], { cwd, env: { ...env, ...tambahan }, timeout: 90_000 });
    return JSON.parse(run.stdout);
  };
  return { cwd, inspect, harness, env, profile: profile.stdout };
}

function assertCompilerResult(result, commandName, error = undefined) {
  assert.equal(result.details.ran, true, result.content[0].text);
  assert.equal(result.isError, Boolean(error), result.content[0].text);
  assert(result.content[0].text.startsWith(commandName + ' — status '));
  if (error) assert.match(result.content[0].text, error);
}

test('Real TypeScript in the sandbox passes and reports TS2322', { timeout: 120_000 }, async (t) => {
  const { cwd, inspect } = sandboxCompiler(t);
  copyTypeScript(cwd);
  writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true }, files: ['fixture.ts'] }));
  writeFileSync(join(cwd, 'fixture.ts'), 'const marker: number = 8;\n');
  assertCompilerResult(await inspect('tsc --noEmit'), 'tsc --noEmit');
  assert.equal(existsSync(join(cwd, 'fixture.js')), false);
  writeFileSync(join(cwd, 'fixture.ts'), 'const marker: number = "invalid";\n');
  assertCompilerResult(await inspect('tsc --noEmit'), 'tsc --noEmit', /fixture\.ts.*TS2322/);
  assert.equal(existsSync(join(cwd, 'fixture.js')), false);
});

test('Real Cargo runs offline with a direct toolchain and reports failures', { timeout: 120_000 }, async (t) => {
  const { cwd, inspect, harness, env, profile } = sandboxCompiler(t, true);
  mkdirSync(join(cwd, 'src'));
  writeFileSync(join(cwd, 'Cargo.toml'), '[package]\nname="fixture_tooling"\nversion="0.1.0"\nedition="2021"\n');
  const src = join(cwd, 'src/lib.rs');
  await assert.rejects(inspect('cargo check', { LOCAL_AGENT_RUST_COPY: '0', PATH: env.PATH.split(':').slice(0, 2).join(':') }), /Rustup shims/);
  writeFileSync(src, 'pub const MARKER: u8 = 8;\n#[test] fn fixture() { assert_eq!(MARKER, 8); }\n');
  assertCompilerResult(await inspect('cargo check'), 'cargo check');
  assertCompilerResult(await inspect('cargo test'), 'cargo test');
  writeFileSync(src, 'pub const MARKER: u8 = "invalid";\n');
  assertCompilerResult(await inspect('cargo check'), 'cargo check', /E0308|mismatched types/);
  writeFileSync(src, '#[test] fn fixture() { panic!("MARKER-CARGO-08"); }\n');
  assertCompilerResult(await inspect('cargo test'), 'cargo test', /MARKER-CARGO-08/);
  const list = [
    ['/bin/sh', ['-c', 'printf x >> "$1"', 'fixture', join(harness, '.rust-toolchain/bin/cargo')]],
    ['/bin/mv', [join(harness, '.rust-toolchain'), join(cwd, 'dipindah')]],
  ];
  for (const [bin, args] of list) {
    const dilarang = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, bin, ...args], { cwd, env, encoding: 'utf8' });
    assert.notEqual(dilarang.status, 0);
    assert.match(dilarang.stderr, /Operation not permitted/i);
  }
});

test('Real Go test and vet run in the sandbox and report failures', { timeout: 120_000 }, async (t) => {
  const { cwd, inspect } = sandboxCompiler(t);
  const src = join(cwd, 'fixture.go');
  const tes = join(cwd, 'fixture_test.go');
  writeFileSync(join(cwd, 'go.mod'), 'module example.test/fixture\n\ngo 1.20\n');
  writeFileSync(src, 'package fixture\nconst Marker = 8\n');
  writeFileSync(tes, 'package fixture\nimport "testing"\nfunc TestFixture(t *testing.T) { if Marker != 8 { t.Fatal("invalid") } }\n');
  assertCompilerResult(await inspect('go test'), 'go test');
  assertCompilerResult(await inspect('go vet'), 'go vet');
  writeFileSync(tes, 'package fixture\nimport "testing"\nfunc TestFixture(t *testing.T) { t.Fatal("MARKER-GO-08") }\n');
  assertCompilerResult(await inspect('go test'), 'go test', /MARKER-GO-08/);
  writeFileSync(src, 'package fixture\nimport "fmt"\nfunc Fixture() { fmt.Printf("%d", "keliru") }\n');
  assertCompilerResult(await inspect('go vet'), 'go vet', /fmt\.Printf.*%d.*string/);
});

test('TSX navigation finds declarations inside a component', () => {
  const text = 'export default function Layar() {\n  const tekan = () => null;\n  function hitung<T,>(x: T) { return x; }\n  return <View onPress={tekan} />;\n}\n';
  assert.deepEqual(codeSymbols(text, 'layar.tsx').map((s) => [s.name, s.lines]), [['Layar', 1], ['tekan', 2], ['hitung', 3]]);
});

test('The check reminder skips pure text and unconfigured code projects', async (t) => {
  const empty = createTestDir(t);
  writeFileSync(join(empty, 'standalone.js'), 'export const a = 1;\n');
  const project = createTestDir(t);
  writeFileSync(join(project, 'package.json'), '{}');
  writeFileSync(join(project, 'note.txt'), 'text');
  writeFileSync(join(project, 'code.ts'), 'export const a = 1;\n');
  const final = { message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'complete' }] }, toolResults: [] };
  const attempt = async (cwd, name) => {
    const pi = fakePi();
    const messagesSent = [];
    pi.sendMessage = (message) => messagesSent.push(message);
    registerEditCycle(pi, async () => undefined);
    pi.events.get('before_agent_start')();
    await pi.events.get('tool_result')({ toolName: 'write', input: { path: join(cwd, name) }, content: [], isError: false }, { cwd });
    await pi.events.get('turn_end')(final, {});
    return messagesSent;
  };
  assert.equal((await attempt(empty, 'standalone.js')).length, 0, 'the directory has no configured project');
  assert.equal((await attempt(project, 'note.txt')).length, 0, 'a text file needs no project check');
  const send = await attempt(project, 'code.ts');
  assert.equal(send.length, 1);
  assert.match(send[0].content, /restate the complete final answer/);
});
