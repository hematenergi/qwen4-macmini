import { settings } from './settings.mjs';
import { httpError } from './network.mjs';

const PROTOCOL_VERSION = '2025-11-25';
const SUPPORTED_VERSIONS = new Set([PROTOCOL_VERSION, '2025-06-18', '2025-03-26']);
const HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

export async function readResponse(res, id) {
  if (!(res.headers.get('content-type') || '').includes('text/event-stream')) return res.json();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let remainder = '';
  let data = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      remainder += value ?? '';
      if (remainder.length > 4 * 1024 * 1024) throw new Error('The MCP response exceeds the size limit.');
      if (done) remainder += '\n\n';
      let end;
      while ((end = remainder.indexOf('\n')) !== -1) {
        const lines = remainder.slice(0, end).replace(/\r$/, '');
        remainder = remainder.slice(end + 1);
        if (lines.startsWith('data:')) {
          size += lines.length;
          if (size > 4 * 1024 * 1024) throw new Error('The MCP response exceeds the size limit.');
          data.push(lines.slice(5).replace(/^ /, ''));
        } else if (!lines && data.length) {
          const message = data.join('\n');
          data = [];
          size = 0;
          if (!message.trim()) continue;
          const response = JSON.parse(message);
          if (response.id === id && ('result' in response || 'error' in response)) return response;
        }
      }
      if (done) throw new Error('The MCP stream ended before sending a response.');
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export function createMcpClient(url, { fetcher = fetch, timeout = 5_000 } = {}) {
  let session, version, connecting;
  let sequence = 0;
  async function send(method, params, signal, notification = false) {
    const id = notification ? undefined : ++sequence;
    const headers = { ...HEADERS };
    if (session) headers['mcp-session-id'] = session;
    if (version) headers['mcp-protocol-version'] = version;
    const res = await fetcher(url, {
      method: 'POST', headers, redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw Object.assign(httpError(res.status), { status: res.status });
    }
    if (notification) {
      await res.body?.cancel();
      return;
    }
    const response = await readResponse(res, id);
    if (response.jsonrpc !== '2.0' || response.id !== id) throw new Error('Unexpected MCP response.');
    if (response.error) throw new Error('MCP: ' + response.error.message);
    if (method === 'initialize') session = res.headers.get('mcp-session-id');
    return response.result;
  }
  function initialize(signal) {
    connecting ??= (async () => {
      session = version = undefined;
      const result = await send('initialize', {
        protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'local-agent', version: '1.0.0' },
      }, signal);
      if (!SUPPORTED_VERSIONS.has(result?.protocolVersion)) throw new Error('Unsupported MCP version.');
      version = result.protocolVersion;
      await send('notifications/initialized', undefined, signal, true);
    })().catch((err) => {
      connecting = undefined;
      throw err;
    });
    return connecting;
  }
  return async (method, params, signal) => {
    await initialize(signal);
    const previous = session;
    try {
      return await send(method, params, signal);
    } catch (err) {
      if (!previous || err.status !== 404) throw err;
      if (session === previous) connecting = undefined;
      await initialize(signal);
      return send(method, params, signal);
    }
  };
}

export async function registerMcp(pi, server, options) {
  await Promise.all(Object.entries(server).map(async ([serverName, url]) => {
    try {
      if (!/^[a-z0-9_]+$/.test(serverName)) throw new Error('Invalid server name.');
      const mcp = createMcpClient(url, options);
      const signal = AbortSignal.timeout(8_000);
      const registered = new Set();
      let cursor;
      do {
        const result = await mcp('tools/list', cursor ? { cursor } : {}, signal);
        for (const tool of result.tools) {
          const slug = tool.name.replace(/[^a-zA-Z0-9_]/g, '_');
          const name = 'mcp_' + serverName + '_' + slug;
          if (!slug || registered.has(name) || !tool.inputSchema) continue;
          registered.add(name);
          pi.registerTool({
            name, label: name, description: tool.description || 'MCP tool ' + tool.name,
            parameters: tool.inputSchema,
            async execute(_id, args, abort) {
              const result = await mcp('tools/call', { name: tool.name, arguments: args }, abort);
              if (result.isError) throw new Error(result.content?.find((c) => c.type === 'text')?.text || 'MCP tool failed.');
              const content = (result.content || []).filter((c) => ['text', 'image'].includes(c.type));
              if (!content.length) content.push({ type: 'text', text: JSON.stringify(result.structuredContent ?? result.content ?? []) });
              return { content, details: {} };
            },
          });
        }
        cursor = result.nextCursor;
      } while (cursor);
    } catch (err) {
      console.error('MCP ' + serverName + ' is unavailable: ' + err.message);
    }
  }));
}

export default async function (pi) {
  await registerMcp(pi, settings.mcp);
}
