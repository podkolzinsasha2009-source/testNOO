const TEST_ID = /^(?!(?:constructor|prototype)$)[a-z0-9][a-z0-9-]{0,80}$/;
const ENTRY_ID = /^(?!(?:constructor|prototype)$)[A-Za-z0-9-]{1,120}$/;
const MAX_TEST_BYTES = 80 * 1024 * 1024;
const JSON_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers: JSON_HEADERS });

async function ownerKey(request) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(user));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function cleanProgress(input) {
  const result = Object.create(null);
  for (const [id, info] of Object.entries(input || {})) {
    if (!TEST_ID.test(id) || !info?.answers || typeof info.answers !== 'object') continue;
    const answers = Object.create(null);
    for (const [key, answer] of Object.entries(info.answers)) {
      if (!ENTRY_ID.test(key) || !Number.isFinite(answer?.at) || answer.at <= 0 || !Object.hasOwn(answer, 'value')) continue;
      if (JSON.stringify(answer.value).length > 5000) continue;
      answers[key] = answer;
    }
    result[id] = { answers, last: Number.isInteger(info.last) ? info.last : undefined };
  }
  return result;
}

async function progressApi(request, bucket, key) {
  if (request.method === 'GET') {
    const saved = await bucket.get(key);
    return json({ state: saved ? await saved.json() : {} });
  }
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'type' }, 415);
  const body = await request.text();
  if (body.length > 3 * 1024 * 1024) return json({ error: 'size' }, 413);
  let incoming;
  try { incoming = cleanProgress(JSON.parse(body)); }
  catch { return json({ error: 'invalid' }, 400); }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const saved = await bucket.get(key);
    const previous = saved ? await saved.json() : {};
    const state = mergeAnswers(previous, incoming);
    if (JSON.stringify(previous) === JSON.stringify(state)) return json({ state });
    const condition = saved ? new Headers({ 'If-Match': saved.httpEtag }) : new Headers({ 'If-None-Match': '*' });
    if (await bucket.put(key, JSON.stringify(state), { onlyIf: condition })) return json({ state });
  }
  return json({ error: 'retry' }, 409);
}

async function testsApi(request, bucket, prefix, id) {
  if (!id && request.method === 'GET') {
    const tests = [];
    let cursor;
    do {
      const page = await bucket.list({ prefix, cursor });
      for (const file of page.objects) tests.push({ id: file.key.slice(prefix.length), revision: file.etag });
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return json({ tests });
  }
  if (!TEST_ID.test(id || '')) return json({ error: 'invalid' }, 400);
  const key = prefix + id;
  if (request.method === 'GET') {
    const file = await bucket.get(key);
    if (!file) return json({ error: 'missing' }, 404);
    return new Response(new Blob(['{"revision":', JSON.stringify(file.etag), ',"test":', await file.arrayBuffer(), '}']), {
      headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
    });
  }
  if (request.method !== 'PUT') return json({ error: 'method' }, 405);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'type' }, 415);
  if (Number(request.headers.get('Content-Length')) > MAX_TEST_BYTES) return json({ error: 'size' }, 413);
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > MAX_TEST_BYTES) return json({ error: 'size' }, 413);
  const head = new TextDecoder().decode(body.slice(0, 2048));
  if (!head.startsWith('{') || !head.includes(`"id":"${id}"`)) return json({ error: 'invalid' }, 400);
  const saved = await bucket.put(key, body);
  return json({ revision: saved.etag });
}

const assetBytes = base64 => Uint8Array.from(atob(base64), char => char.charCodeAt(0));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') {
      if (!env.BUCKET) return json({ ready: false }, 503);
      await env.BUCKET.head('health');
      return json({ ready: true });
    }
    if (url.pathname.startsWith('/api/')) {
      const owner = await ownerKey(request);
      if (!owner) return json({ error: 'auth' }, 401);
      if (!env.BUCKET) return json({ error: 'storage' }, 503);
      if (url.pathname === '/api/progress') return progressApi(request, env.BUCKET, `${owner}/progress`);
      const match = /^\/api\/tests(?:\/([a-z0-9-]+))?$/.exec(url.pathname);
      if (match) return testsApi(request, env.BUCKET, `${owner}/tests/`, match[1]);
      return json({ error: 'missing' }, 404);
    }
    const asset = FILES[url.pathname === '/' ? '/index.html' : url.pathname];
    if (!asset || !['HEAD', 'GET'].includes(request.method)) return new Response('Страница не найдена', { status: 404 });
    if (url.pathname === '/starter-pack.json' && !await ownerKey(request)) return json({ error: 'auth' }, 401);
    const body = request.method === 'HEAD' ? null : asset.text ?? assetBytes(asset.base64);
    return new Response(body, {
      headers: { ...JSON_HEADERS, 'Content-Type': asset.type },
    });
  },
};
