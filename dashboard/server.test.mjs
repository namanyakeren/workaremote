import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { dashboard } from './server.mjs';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

test('dashboard authenticates and uses the existing relay API', async t => {
  const online = '123456789';
  const offline = '987654321';
  const viewer = 'https://remote.test/v#sid=one&token=once';
  const calls = [];
  const relay = await listen(t, createServer(async (req, res) => {
    calls.push([req.method, req.url, req.headers.authorization]);
    if (req.url === '/api/v1/agents') {
      res.end(JSON.stringify({ agents: [{ agent_id: online, online: true }, { agent_id: offline, online: false }] }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const { agent_id } = JSON.parse(body);
    if (agent_id !== online) res.statusCode = agent_id === offline ? 409 : 404;
    res.end(JSON.stringify({ url: viewer, token: 'once' }));
  }));
  const url = await listen(t, dashboard({ relay, panelKey: 'relay-key', username: 'operator', password: 'dashboard-secret' }));
  const auth = { Authorization: `Basic ${Buffer.from('operator:dashboard-secret').toString('base64')}` };
  const session = id => `/agents/${id}/session`;
  const createSession = { method: 'POST', headers: { ...auth, 'X-Worka-Dashboard': '1' } };

  const unauthorized = await fetch(url);
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('www-authenticate'), /^Basic /);
  assert.equal((await fetch(url + '/agents')).status, 401);
  assert.equal((await fetch(url + session(online), { method: 'POST', headers: auth })).status, 403);
  assert.deepEqual(calls, []);

  const page = await (await fetch(url, { headers: auth })).text();
  assert.match(page, /<title>Perangkat/);
  assert.doesNotMatch(page, /relay-key|dashboard-secret/);
  const agents = await (await fetch(url + '/agents', { headers: auth })).json();
  assert.deepEqual(agents.agents.map(agent => agent.online), [true, false]);
  const connected = await fetch(url + session(online), createSession);
  assert.equal(connected.status, 201);
  assert.deepEqual(await connected.json(), { url: viewer });
  assert.equal((await fetch(url + session(offline), createSession)).status, 409);
  assert.equal((await fetch(url + session('111111111'), createSession)).status, 404);
  assert.deepEqual(calls, [
    ['GET', '/api/v1/agents', 'Bearer relay-key'],
    ...Array.from({ length: 3 }, () => ['POST', '/api/v1/sessions', 'Bearer relay-key'])
  ]);
});
