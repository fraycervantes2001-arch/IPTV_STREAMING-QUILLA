const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const QRCode = require('qrcode');

const sessions = new Map();
const lifetime = 180_000;
const port = Number(process.env.PORT || 8096);
const origin = new URL(process.env.QUILLA_ORIGIN || 'http://localhost:' + port);
const assets = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.json', 'application/json'],
  ['.png', 'image/png'], ['.webp', 'image/webp']
]);
const token = () => randomBytes(24).toString('base64url');
const validToken = value => typeof value === 'string' && /^[\w-]{32}$/.test(value);

function json(response, status, data) {
  response.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(data));
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString();
    if (body.length > 16000) throw new Error('Body too large');
  }
  return JSON.parse(body);
}

async function pair(request, response, action) {
  if (request.method !== 'POST' || request.headers.origin !== origin.origin ||
      request.headers['content-type'] !== 'application/json') return json(response, 403, {});
  const data = await readBody(request);
  const now = Date.now();
  for (const [id, session] of sessions) if (session.expires <= now) sessions.delete(id);
  if (action === 'create') {
    if (sessions.size >= 100) return json(response, 429, {});
    if (typeof data.key !== 'string' || !/^[\w-]{87}$/.test(data.key)) return json(response, 400, {});
    const id = token();
    const receiver = token();
    const link = new URL(origin);
    link.hash = new URLSearchParams({pair: id, key: data.key});
    sessions.set(id, {receiver, expires: now + lifetime});
    const qr = await QRCode.toString(link.href, {type: 'svg', margin: 4});
    return json(response, 201, {id, receiver, qr});
  }
  const session = validToken(data.id) && sessions.get(data.id);
  if (!session) return json(response, 410, {});
  if (action === 'send') {
    if (session.payload) return json(response, 409, {});
    if (typeof data.key !== 'string' || !/^[\w-]{87}$/.test(data.key) ||
        typeof data.iv !== 'string' || !/^[\w-]{16}$/.test(data.iv) ||
        typeof data.cipher !== 'string' || !/^[\w-]{24,12000}$/.test(data.cipher)) return json(response, 400, {});
    session.payload = {key: data.key, iv: data.iv, cipher: data.cipher};
    return json(response, 200, {});
  }
  if (data.receiver !== session.receiver) return json(response, 403, {});
  if (action === 'cancel' || session.payload) sessions.delete(data.id);
  return json(response, 200, action === 'receive' ? {payload: session.payload || null} : {});
}

createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const pathname = new URL(request.url, origin).pathname;
    const match = /^\/api\/pair\/(create|send|receive|cancel)$/.exec(pathname);
    if (match) return await pair(request, response, match[1]);
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    const contentType = assets.get(path.extname(name));
    if (request.method !== 'GET' || !contentType || !/^[\w.-]+$/.test(name)) return json(response, 404, {});
    const content = await readFile(path.join(__dirname, 'public', name));
    response.writeHead(200, {'Content-Type': contentType, 'Cache-Control': 'no-cache'});
    response.end(content);
  } catch (error) {
    json(response, error.code === 'ENOENT' ? 404 : 400, {});
  }
}).listen(port, '127.0.0.1', () => console.log('IPTV Quilla escucha en 127.0.0.1:' + port));

