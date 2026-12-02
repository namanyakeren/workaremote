import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const html = readFileSync(new URL('./index.html', import.meta.url));

export function dashboard({ relay, panelKey, username, password }) {
  if (!relay || !panelKey || !username || !password || username.includes(':')) {
    throw new Error('Isi WORKA_RELAY_URL, WORKA_PANEL_KEY, DASHBOARD_USER, dan DASHBOARD_PASSWORD. Username tidak boleh mengandung titik dua.');
  }
  const base = new URL(relay);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('WORKA_RELAY_URL harus URL HTTP(S) tanpa kredensial.');
  }
  const digest = value => createHash('sha256').update(value).digest();
  const credentials = digest(`${username}:${password}`);

  return createServer(async (req, res) => {
    const reply = (status, data, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const token = /^Basic (\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
    if (!timingSafeEqual(credentials, digest(Buffer.from(token, 'base64')))) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Worka Remote", charset="UTF-8"');
      return reply(401, { error: 'Login diperlukan.' });
    }
    if (req.method === 'GET' && req.url === '/') return reply(200, html, 'text/html; charset=utf-8');

    const list = req.method === 'GET' && req.url === '/agents';
    const session = req.method === 'POST' && /^\/agents\/([0-9]{9})\/session$/.exec(req.url);
    if (!list && !session) return reply(404, { error: 'Halaman tidak ditemukan.' });
    // Custom header requires a preflight from other origins, which we do not allow.
    if (session && req.headers['x-worka-dashboard'] !== '1') return reply(403, { error: 'Permintaan ditolak.' });

    try {
      const headers = { Authorization: `Bearer ${panelKey}` };
      const options = { headers, signal: AbortSignal.timeout(8000), redirect: 'error' };
      if (session) {
        headers['Content-Type'] = 'application/json';
        options.method = 'POST';
        options.body = JSON.stringify({ agent_id: session[1] });
      }
      const upstream = await fetch(new URL(list ? '/api/v1/agents' : '/api/v1/sessions', base), options);
      if (session && upstream.status === 404) return reply(404, { error: 'Mesin tidak ditemukan.' });
      if (session && upstream.status === 409) return reply(409, { error: 'Mesin sedang offline.' });
      if (!upstream.ok) throw new Error('Relay rejected the request');
      const result = await upstream.json();
      if (list) {
        if (!Array.isArray(result.agents)) throw new Error('Invalid agent list');
        return reply(200, { agents: result.agents });
      }
      const viewer = new URL(result.url);
      if (!['http:', 'https:'].includes(viewer.protocol) || viewer.username || viewer.password || viewer.pathname !== '/v') {
        throw new Error('Invalid viewer URL');
      }
      return reply(201, { url: viewer.href });
    } catch (error) {
      console.error('[dashboard]', error.message);
      return reply(502, { error: 'Relay tidak bisa dihubungi atau konfigurasi relay tidak valid.' });
    }
  });
}
