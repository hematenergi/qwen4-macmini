import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { validateUrl, pinnedLookup, resolveDestination } from './domain.mjs';

function forwardHeaders(header) {
  const result = { ...header };
  for (const name of ['connection', 'proxy-connection', 'proxy-authorization', 'proxy-authenticate',
    'keep-alive', 'te', 'trailer', 'transfer-encoding', 'upgrade',
    ...(header.connection || '').toLowerCase().split(',').map((x) => x.trim())]) {
    delete result[name];
  }
  return result;
}

export async function startBrowserProxy(policy) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = validateUrl(req.url, policy);
      if (url.protocol !== 'http:') throw new Error('Use CONNECT for HTTPS.');
      const address = await resolveDestination(url);
      if (res.destroyed) return;
      const upstream = http.request({
        host: url.hostname.replace(/^\[|\]$/g, ''), lookup: pinnedLookup(address), port: url.port || 80, agent: false,
        path: url.pathname + url.search, method: req.method,
        headers: { ...forwardHeaders(req.headers), host: url.host },
      }, (response) => {
        res.writeHead(response.statusCode, forwardHeaders(response.headers));
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      upstream.setTimeout(45_000, () => upstream.destroy());
      upstream.on('error', () => {
        if (res.headersSent) res.destroy();
        else res.writeHead(502).end();
      });
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      res.writeHead(403, { 'x-local-agent-blocked': '1' }).end('Destination blocked.');
    }
  });

  server.on('connect', async (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    socket.pause();
    try {
      const url = validateUrl('https://' + req.url, policy);
      if (url.pathname !== '/' || url.search) throw new Error('Invalid CONNECT destination.');
      const address = await resolveDestination(url);
      if (socket.destroyed) return;
      const upstream = net.connect({
        host: url.hostname.replace(/^\[|\]$/g, ''), lookup: pinnedLookup(address), port: Number(url.port || 443),
      });
      upstream.setTimeout(45_000, () => upstream.destroy());
      upstream.on('error', () => socket.destroy());
      socket.on('close', () => upstream.destroy());
      upstream.on('close', () => socket.destroy());
      upstream.once('connect', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        socket.pipe(upstream).pipe(socket);
        socket.resume();
      });
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
  });

  const remoteSocket = new Set();
  server.on('connection', (socket) => {
    remoteSocket.add(socket);
    socket.once('close', () => remoteSocket.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  server.unref();
  return {
    address: 'http://127.0.0.1:' + server.address().port,
    close() {
      server.close();
      for (const socket of remoteSocket) socket.destroy();
    },
  };
}
