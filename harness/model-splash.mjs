import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const BASE = 'http://127.0.0.1:8000/v1';

export function modelProfile(info) {
  const contextWindow = [info?.context_length, info?.max_model_len]
    .filter((n) => Number.isSafeInteger(n) && n > 0).reduce((a, b) => Math.min(a, b), Infinity);
  if (typeof info?.id !== 'string' || !info.id || !Number.isFinite(contextWindow)) {
    throw new Error('Splash did not report a valid model ID and context limit.');
  }
  return {
    id: info.id, name: info.id, reasoning: true,
    input: Array.isArray(info.input_modalities) && info.input_modalities.length ? info.input_modalities : ['text'],
    contextWindow, maxTokens: Math.min(contextWindow, 16384),
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

export async function writeModelProfile(resolveDestination, fetcher = fetch) {
  const res = await fetcher(BASE + '/models', { signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!res.ok) throw new Error('Splash /v1/models returned HTTP ' + res.status);
  const model = modelProfile((await res.json()).data?.[0]);
  const providers = { "splash-local": { api: 'openai-completions', baseUrl: BASE, apiKey: 'IGNORED', models: [model] } };
  const tmp = resolveDestination + '.' + randomUUID();
  await writeFile(tmp, JSON.stringify({ providers }), { flag: 'wx', mode: 0o600 });
  try {
    await rename(tmp, resolveDestination);
  } finally {
    await rm(tmp, { force: true });
  }
  return model.id;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await writeModelProfile(process.argv[2]));
  } catch (err) {
    console.error('Could not configure the Splash model profile: ' + err.message);
    process.exitCode = 1;
  }
}
