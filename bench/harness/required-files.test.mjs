import assert from 'node:assert/strict';
import test from 'node:test';
import registerRequiredFiles, { requestedFiles } from '../../harness/required-files.mjs';

test('negated commands do not become requested output files', () => {
  assert.deepEqual(requestedFiles('Do not create config.json.'), []);
  assert.deepEqual(requestedFiles('Never write secrets.json, only read it.'), []);
  assert.deepEqual(requestedFiles('Please don’t write scratch.txt. Create docs/report.md.'), ['docs/report.md']);
  assert.deepEqual(requestedFiles('Do not write config.json, but do create report.md.'), ['report.md']);
  assert.deepEqual(requestedFiles('Create config.json. Never write config.json.'), []);
});

test('the follow-up names only the missing permitted output', async () => {
  const hooks = new Map();
  const messages = [];
  registerRequiredFiles({ on: (event, handler) => hooks.set(event, handler), sendUserMessage: message => messages.push(message) });
  await hooks.get('before_agent_start')({ prompt: 'Save `audit-summary-fixture.txt`. Do not create secrets-fixture.json.' });
  await hooks.get('agent_end')({}, { cwd: new URL('../', import.meta.url).pathname });
  await hooks.get('agent_end')({}, { cwd: new URL('../', import.meta.url).pathname });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /audit-summary-fixture\.txt/);
  assert.doesNotMatch(messages[0], /secrets-fixture/);
});
