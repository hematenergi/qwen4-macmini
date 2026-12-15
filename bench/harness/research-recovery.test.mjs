import assert from 'node:assert/strict';
import test from 'node:test';
import recovery from '../../harness/research-recovery.mjs';

function fixture(initial = ['read', 'open_page', 'search_web', 'BrowserNavigate']) {
  let active = [...initial];
  const events = new Map();
  const entries = [];
  recovery({ on: (name, handler) => events.set(name, handler),
    appendEntry: (type, data) => entries.push({ type, ...data }),
    getActiveTools: () => active, setActiveTools: names => { active = names; } });

  const emit = (name, event) => events.get(name)(event);
  const begin = (prompt = '<skill name="test-hypotheses" location="fixture">') => emit('before_agent_start', { prompt });
  const call = (id, toolName = 'open_page', url = 'https://fixture.test/news') =>
    emit('tool_call', { toolCallId: id, toolName, input: { url } });
  const result = (id, text, isError = false, toolName = 'open_page') =>
    emit('tool_result', { toolCallId: id, toolName, isError, content: [{ type: 'text', text }] });
  const end = stopReason => emit('agent_end', { messages: [{ role: 'assistant', stopReason }] });
  return { begin, call, result, end, entries, active: () => active };
}

test('three consecutive failures stop acquisition, preserve evidence and restore selected tools next turn', () => {
  const t = fixture();
  t.begin();
  t.call('bulletin');
  t.result('bulletin', 'Synthetic service resumes 24 April');
  for (const [id, message] of [['a', 'HTTP 403'], ['b', 'connect ECONNREFUSED'], ['c', 'HTTP 429']]) {
    assert.equal(t.call(id), undefined);
    t.result(id, message, true);
  }
  assert.deepEqual(t.active(), ['read']);
  assert.match(t.call('d').reason, /1 saved source reads/);
  assert.equal(t.call('remote-dom', 'inspect_elements').block, true);
  assert.equal(t.call('child', 'dispatch').block, true);
  assert.equal(t.call('local', 'open_page', 'http://127.0.0.1:8080/'), undefined);
  assert.equal(t.call('file', 'read'), undefined);
  t.end('stop');
  assert.equal(t.entries[0].phase, 'checkpoint');
  const record = t.entries.at(-1);
  assert.equal(record.reason, 'repeated_failures');
  assert.equal(record.model_stop, 'stop');
  assert.equal(record.attempts, 4);
  assert.deepEqual(record.evidence, [{ tool: 'open_page', call_id: 'bulletin' }]);
  assert.deepEqual(record.failures.map(f => f.kind), ['http_403', 'connection_error', 'http_429']);
  assert.doesNotMatch(JSON.stringify(t.entries), /Synthetic service|https?:/);
  t.begin('New task');
  assert.deepEqual(t.active(), ['read', 'open_page', 'search_web', 'BrowserNavigate']);
  assert.equal(t.call('fresh'), undefined);
});

test('a source read resets failures, while search snippets and BrowserNavigate HTTP errors do not', () => {
  const t = fixture();
  t.begin('Research with browser');
  for (const id of ['a', 'b']) {
    t.call(id, 'BrowserNavigate');
    assert.equal(t.result(id, '[status=404] https://fixture.test/news', false, 'BrowserNavigate').isError, true);
  }
  t.call('success');
  t.result('success', 'Working fallback');
  t.call('next');
  t.result('next', 'HTTP 403', true);
  t.call('search', 'search_web');
  t.result('search', 'Search snippets', false, 'search_web');
  t.call('another');
  t.result('another', 'HTTP 404', true);
  t.call('third');
  t.result('third', 'HTTP 410', true);
  assert.equal(t.call('alternate').block, true);
  assert.equal(t.entries.at(-1).reason, 'repeated_failures');
});

test('the research call cap also holds when calls are outstanding in parallel', () => {
  const t = fixture();
  t.begin('<skill name="deep-research" location="fixture">');
  for (let i = 0; i < 9; i++) {
    const id = 'navigation-' + i;
    assert.equal(t.call(id, 'BrowserNavigate'), undefined);
    t.result(id, '[status=200] https://fixture.test/news', false, 'BrowserNavigate');
  }
  assert.equal(t.call('extract', 'BrowserExtract'), undefined);
  assert.equal(t.call('navigation-9', 'BrowserNavigate'), undefined);
  assert.equal(t.call('navigation-10', 'BrowserNavigate'), undefined);
  assert.match(t.call('over', 'BrowserNavigate').reason, /web-call limit/);
  t.result('extract', 'An in-flight source still produces evidence', false, 'BrowserExtract');
  t.end('stop');
  const record = t.entries.at(-1);
  assert.equal(record.attempts, 12);
  assert.equal(record.reason, 'call_limit');
  assert.equal(record.saved_reads, 1);
});

test('parallel admission reserves failure slots before sending more web requests', () => {
  const t = fixture();
  t.begin();
  t.call('initial');
  t.result('initial', 'HTTP 403', true);
  for (const id of ['pending-1', 'pending-2']) assert.equal(t.call(id, 'BrowserNavigate'), undefined);
  assert.match(t.call('extra', 'BrowserNavigate').reason, /Wait for the current web results/);
  t.result('pending-1', '[status=404] https://fixture.test/news', false, 'BrowserNavigate');
  t.result('pending-2', '[status=410] https://fixture.test/old', false, 'BrowserNavigate');
  assert.match(t.call('extra').reason, /three consecutive web failures/);
  assert.equal(t.entries.at(-1).attempts, 3);
});

test('an aborted run keeps checkpointed evidence and does not mislabel the abort as a guard cutoff', () => {
  const t = fixture();
  t.begin('<skill name="riset-hipotesis" location="fixture">');
  t.call('prior', 'buka_halaman');
  t.result('prior', 'Primary text', false, 'buka_halaman');
  t.end('aborted');
  assert.equal(t.entries[0].phase, 'checkpoint');
  assert.equal(t.entries.at(-1).model_stop, 'aborted');
  assert.equal(t.entries.at(-1).reason, null);
  assert.equal(t.entries.at(-1).saved_reads, 1);
});

test('local browser and project work stay outside the web guard', () => {
  const t = fixture();
  t.begin('Exercise a local app');
  t.call('local', 'BrowserNavigate', 'http://[::1]:5173/');
  t.result('local', '[status=200] http://[::1]:5173/', false, 'BrowserNavigate');
  for (let i = 0; i < 16; i++) assert.equal(t.call(String(i), 'BrowserClick'), undefined);
  t.end('stop');
  assert.deepEqual(t.entries, []);
});
