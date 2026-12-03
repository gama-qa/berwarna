import assert from 'node:assert/strict';
import test from 'node:test';

import { checkLaptopConnection, checkLaptopHealth, chooseSource, laptopStatusLabel, normalizeServerUrl } from '../services/aiSourceCore.ts';

test('server address: bare IP gets http and port 8000, explicit parts are kept, junk is rejected', () => {
  assert.equal(normalizeServerUrl('192.168.1.7'), 'http://192.168.1.7:8000');
  assert.equal(normalizeServerUrl('  http://192.168.1.7:8000/ '), 'http://192.168.1.7:8000');
  assert.equal(normalizeServerUrl('192.168.0.20:9000'), 'http://192.168.0.20:9000');
  assert.equal(normalizeServerUrl('https://laptop.local'), 'https://laptop.local:8000');
  for (const bad of ['', '   ', 'http://', 'a b', '192.168.1.7:99999', '192.168.1.7:0', 'ftp://x', 'http://x/<script>']) {
    assert.equal(normalizeServerUrl(bad), null, bad);
  }
});

test('source choice: laptop first, local second, ask only when allowed and nothing is running', () => {
  const base = { laptop: false, local: false, installing: false, declined: false, ask: true };
  assert.equal(chooseSource({ ...base, laptop: true, local: true }), 'laptop');
  assert.equal(chooseSource({ ...base, local: true }), 'local');
  assert.equal(chooseSource(base), 'ask');
  assert.equal(chooseSource({ ...base, ask: false }), 'none'); // follow-ups and retries never pop the dialog
  assert.equal(chooseSource({ ...base, declined: true }), 'none'); // "Nanti saja" is respected
  assert.equal(chooseSource({ ...base, installing: true }), 'none'); // a download is already running
  assert.equal(chooseSource({ ...base, installing: true, local: true }), 'local');
});

const HEALTH = { status: 'ok', color_engine: 'ok', reference_colors: 62, ai: null };
const URL = 'http://laptop.local:8000';

test('connection measures basic server latency and verifies vision readiness separately', async () => {
  const urls: string[] = [];
  const request: typeof fetch = async (url) => {
    urls.push(String(url));
    return Response.json(urls.length === 1 ? HEALTH : {
      ...HEALTH, ai: { ready: true, model: 'qwen3.5:4b', vision_supported: true },
    });
  };
  const result = await checkLaptopConnection(URL, request);
  assert.deepEqual(urls, [`${URL}/health?check_ai=false`, `${URL}/health?check_ai=true`]);
  assert.equal(result.ready, true);
  assert.equal(result.model, 'qwen3.5:4b');
  assert.ok(result.latencyMs !== null && result.latencyMs >= 0);
});

test('unknown model readiness still reports the successfully checked server', async () => {
  for (const ai of [null, { ready: true, vision_supported: null }]) {
    const result = await checkLaptopConnection(URL, async () => Response.json({ ...HEALTH, ai }));
    assert.equal(result.reachable, true);
    assert.equal(result.ready, null);
    assert.match(laptopStatusLabel(result), /belum terverifikasi/);
  }

  const result = await checkLaptopConnection(URL, async (url) => {
    if (String(url).endsWith('true')) throw new TypeError('network unavailable during model check');
    return Response.json(HEALTH);
  });
  assert.equal(result.reachable, true);
  assert.equal(result.ready, null);
});

test('an explicit model failure is distinct from unknown readiness', async () => {
  const result = await checkLaptopConnection(URL, async () => Response.json({
    ...HEALTH, ai: { ready: false, detail: 'model belum terpasang' },
  }));
  assert.equal(result.reachable, true);
  assert.equal(result.ready, false);
  assert.match(laptopStatusLabel(result), /model AI belum siap/);
});

test('connection differentiates a bad HTTP response, network failure and timeout', async () => {
  for (const response of [new Response('bad', { status: 503 }), Response.json({ status: 'ok' }), new Response('not JSON')]) {
    const result = await checkLaptopHealth(URL, false, async () => response);
    assert.equal(result.failure, 'invalid-response');
    assert.equal(result.reachable, false);
  }
  const down = await checkLaptopHealth(URL, false, async () => { throw new TypeError('network unavailable'); });
  assert.equal(down.failure, 'network');

  const timedOut = await checkLaptopHealth(URL, false, async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), 10);
  assert.equal(timedOut.failure, 'timeout');
  assert.equal(timedOut.latencyMs, null);
});
