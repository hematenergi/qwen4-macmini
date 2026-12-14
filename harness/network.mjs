import http from 'node:http';
import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { validateUrl, pinnedLookup, resolveDestination } from './domain.mjs';

const TTL = 10 * 60_000;
const RESPONSE_LIMIT = 4 * 1024 * 1024;

export function createCache({ now = Date.now, wait = delay } = {}) {
  const data = new Map();
  return async (key, load, signal) => {
    signal?.throwIfAborted();
    const previous = data.get(key);
    if (previous?.expiresAt > now()) return previous.contents;
    for (let attempt = 0; ; attempt++) {
      try {
        const contents = await load(signal);
        data.delete(key);
        data.set(key, { contents, expiresAt: now() + TTL });
        if (data.size > 32) data.delete(data.keys().next().value);
        return contents;
      } catch (err) {
        signal?.throwIfAborted();
        if (attempt === 2 || !err.retryable) throw err;
        await wait(250 * 2 ** attempt, undefined, { signal });
      }
    }
  };
}

export function httpError(status) {
  return Object.assign(new Error('HTTP ' + status), { retryable: status === 429 || status >= 500 });
}

export function networkError(err) {
  if (err.name === 'AbortError') return err;
  return Object.assign(err, { retryable: true });
}

async function fetchResponse(url, signal) {
  let address;
  try {
    address = await resolveDestination(url);
  } catch (err) {
    if (err.code) throw networkError(err);
    throw err;
  }
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.get(url, {
      agent: false,
      lookup: pinnedLookup(address),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    }, (res) => {
      const { statusCode: status, headers } = res;
      if (status < 200 || status >= 300) {
        res.destroy();
        resolve({ status, headers });
        return;
      }
      const parts = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size <= RESPONSE_LIMIT) parts.push(chunk);
        else {
          reject(new Error('The page exceeds the 4 MiB limit.'));
          res.destroy();
        }
      });
      res.on('error', (err) => reject(networkError(err)));
      res.on('end', () => resolve({ status, headers, body: Buffer.concat(parts).toString('utf8') }));
    });
    req.on('error', (err) => {
      if (err.name === 'AbortError' && !signal?.aborted) err.retryable = true;
      reject(err.name === 'AbortError' ? err : networkError(err));
    });
  });
}

export async function fetchPage(address, signal, policy) {
  let url = validateUrl(address, policy);
  for (let redirect = 0; redirect <= 10; redirect++) {
    const { status, headers, body } = await fetchResponse(url, signal);
    if ([301, 302, 303, 307, 308].includes(status) && headers.location) {
      url = validateUrl(new URL(headers.location, url).href, policy);
    } else {
      if (status < 200 || status >= 300) throw httpError(status);
      return { mediaType: headers['content-type'] || '', body };
    }
  }
  throw new Error('Too many redirects.');
}
