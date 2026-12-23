import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

/**
 * Optional per-app proxy. When set, yt-dlp, audio/video streaming, lyrics and
 * suggestions all go through this proxy instead of requiring a system-wide VPN.
 * Supports http://, https://, socks5:// and socks5h:// proxies.
 */
let currentUrl = '';
let configPath = '';

export function normalizeProxy(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(u.protocol)) return '';
    const port = Number(u.port);
    if (!u.hostname || !port || port < 1 || port > 65535) return '';
    const auth = u.username
      ? `${encodeURIComponent(decodeURIComponent(u.username))}:${encodeURIComponent(decodeURIComponent(u.password))}@`
      : '';
    return `${u.protocol}//${auth}${u.hostname}:${port}`;
  } catch {
    return '';
  }
}

export function initProxy(userDataDir: string): void {
  configPath = path.join(userDataDir, 'proxy.json');
  try {
    const saved = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    currentUrl = normalizeProxy(saved?.url);
  } catch {
    currentUrl = '';
  }
}

export function getProxyUrl(): string {
  return currentUrl;
}

export function setProxyUrl(value: unknown): string {
  currentUrl = normalizeProxy(value);
  if (configPath) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ url: currentUrl }), 'utf8');
  }
  return currentUrl;
}

function connectHttpProxy(proxy: URL, host: string, port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({
      host: proxy.hostname,
      port: Number(proxy.port) || 80,
      timeout: 15_000,
    });
    const onError = (err: Error) => {
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    };
    let buffer = '';
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('latin1');
      const end = buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      const status = Number(/^HTTP\/\d\.\d\s+(\d+)/.exec(buffer)?.[1] || 0);
      if (status !== 200) {
        socket.destroy();
        reject(new Error(`Прокси вернул код ${status || 'ошибку соединения'}`));
        return;
      }
      resolve(socket);
    };
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Прокси не ответил за 15 секунд'));
    }, 15_000);
    socket.on('error', onError);
    socket.on('data', onData);
    socket.on('connect', () => {
      const auth = proxy.username
        ? `Proxy-Authorization: Basic ${Buffer.from(
            `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`,
          ).toString('base64')}\r\n`
        : '';
      socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`);
    });
  });
}

function connectSocks5(proxy: URL, host: string, port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({
      host: proxy.hostname,
      port: Number(proxy.port) || 1080,
      timeout: 15_000,
    });
    let stage = 0;
    let buffer = Buffer.alloc(0);
    const fail = (err: Error) => {
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    };
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (stage === 0) {
        if (buffer.length < 2) return;
        if (buffer[0] !== 5 || buffer[1] === 255) {
          fail(new Error('SOCKS5 прокси не поддерживает аутентификацию'));
          return;
        }
        stage = 1;
        buffer = buffer.subarray(2);
        const hostBuf = Buffer.from(host, 'ascii');
        socket.write(
          Buffer.from([5, 1, 0, 3, hostBuf.length, ...hostBuf, (port >> 8) & 255, port & 255]),
        );
      }
      if (stage === 1) {
        if (buffer.length < 4) return;
        if (buffer[1] !== 0) {
          fail(new Error(`SOCKS5 прокси вернул ошибку ${buffer[1]}`));
          return;
        }
        const atyp = buffer[3];
        const addrLen = atyp === 1 ? 4 : atyp === 4 ? 16 : atyp === 3 ? buffer[4] + 1 : 0;
        if (buffer.length < 4 + addrLen + 2) return;
        clearTimeout(timer);
        socket.removeListener('data', onData);
        socket.removeListener('error', fail);
        resolve(socket);
      }
    };
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('SOCKS5 прокси не ответил за 15 секунд'));
    }, 15_000);
    socket.on('error', fail);
    socket.on('data', onData);
    socket.on('connect', () => {
      const user = proxy.username ? Buffer.from(decodeURIComponent(proxy.username)) : null;
      const pass = proxy.password ? Buffer.from(decodeURIComponent(proxy.password)) : null;
      if (user && pass) {
        socket.write(
          Buffer.concat([Buffer.from([5, 1, 2]), Buffer.from([user.length]), user, Buffer.from([pass.length]), pass]),
        );
      } else {
        socket.write(Buffer.from([5, 1, 0]));
      }
    });
  });
}

async function openSocket(host: string, port: number): Promise<net.Socket | tls.TLSSocket> {
  const proxyUrl = currentUrl;
  if (!proxyUrl || host === '127.0.0.1' || host === 'localhost' || host === '::1') {
    return net.connect({ host, port, timeout: 15_000 });
  }
  const proxy = new URL(proxyUrl);
  const socks = proxy.protocol === 'socks5:' || proxy.protocol === 'socks5h:';
  const plain = socks ? await connectSocks5(proxy, host, port) : await connectHttpProxy(proxy, host, port);
  return tls.connect({ socket: plain, servername: host });
}

export interface ProxyRequestOptions {
  hostname: string;
  port?: number | string;
  path: string;
  method?: string;
  headers?: Record<string, string>;
}

export async function proxyHttpsRequest(
  options: ProxyRequestOptions,
  body?: string | Buffer,
): Promise<http.IncomingMessage> {
  const port = Number(options.port) || 443;
  const socket = await openSocket(options.hostname, port);
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = https.request(
      {
        ...options,
        port,
        agent: false,
        createConnection: () => socket,
      },
      resolve,
    );
    req.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
    if (body) req.write(body);
    req.end();
  });
}

export interface ProxyFetchResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: () => Promise<string>;
  bytes: () => Promise<Buffer>;
  json: () => Promise<any>;
}

/** Drop-in subset of fetch() that respects the configured app proxy. */
export async function proxyFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  redirects = 4,
): Promise<ProxyFetchResponse> {
  const parsed = new URL(url);
  const res = await proxyHttpsRequest(
    {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: `${parsed.pathname}${parsed.search}`,
      method: init.method || 'GET',
      headers: { ...init.headers, host: parsed.host },
    },
    init.body,
  );
  const status = res.statusCode || 0;
  const location = res.headers.location;
  if (status >= 300 && status < 400 && location && redirects > 0) {
    res.resume();
    return proxyFetch(new URL(location, parsed).toString(), init, redirects - 1);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of res) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const data = Buffer.concat(chunks);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: res.headers,
    text: async () => data.toString('utf8'),
    bytes: async () => data,
    json: async () => JSON.parse(data.toString('utf8')),
  };
}

export async function testProxy(url = getProxyUrl()): Promise<{ ok: boolean; error?: string }> {
  const candidate = normalizeProxy(url);
  if (!candidate) return { ok: false, error: 'Адрес прокси не задан' };
  const previous = currentUrl;
  currentUrl = candidate;
  try {
    const res = await proxyFetch('https://www.youtube.com/robots.txt', {
      headers: { 'user-agent': 'Platinum/0.2', accept: '*/*' },
    });
    return res.ok ? { ok: true } : { ok: false, error: `Сервер ответил ${res.status}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Не удалось подключиться' };
  } finally {
    currentUrl = previous;
  }
}
