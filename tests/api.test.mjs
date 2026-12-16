import assert from 'node:assert/strict'
import { createDecipheriv, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { loadPredictionData, FETCH_ERROR_MESSAGE } from '../src/lib/api.ts'

const options = () => ({
  baseUrl: 'https://example.test/lottery/',
  limit: 50,
  offset: 0,
  signal: new AbortController().signal,
})

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
})

test('health succeeds before requesting predictions; custom limit is sent', async (t) => {
  const events = []
  const payload = { sample: [] }
  t.mock.method(globalThis, 'fetch', async (url) => {
    events.push(url)
    return events.length === 1 ? json({ status: 'ok' }) : json(payload)
  })
  const result = await loadPredictionData({
    ...options(), limit: 100, onHealthy: () => events.push('healthy'),
  })
  assert.deepEqual(result, payload)
  assert.deepEqual(events, [
    'https://example.test/lottery/health', 'healthy',
    'https://example.test/lottery/api/v1/predictions?limit=100&offset=0',
  ])
})

for (const health of [{ status: 'NG' }, {}, null]) {
  test(`health ${JSON.stringify(health)} stops predictions request`, async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json(health))
    await assert.rejects(loadPredictionData(options()), { message: FETCH_ERROR_MESSAGE })
    assert.equal(fetchMock.mock.callCount(), 1)
  })
}

for (const code of [403, 404, 500]) {
  test(`health HTTP ${code} stops predictions request`, async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json({}, code))
    await assert.rejects(loadPredictionData(options()), { message: FETCH_ERROR_MESSAGE })
    assert.equal(fetchMock.mock.callCount(), 1)
  })
}

test('predictions HTTP error is rejected after a successful health check', async (t) => {
  let call = 0
  t.mock.method(globalThis, 'fetch', async () =>
    ++call === 1 ? json({ status: 'ok' }) : json({}, 500))
  await assert.rejects(loadPredictionData(options()), { message: FETCH_ERROR_MESSAGE })
  assert.equal(call, 2)
})

test('invalid JSON does not count as a healthy response', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('<html>Error</html>'))
  await assert.rejects(loadPredictionData(options()), SyntaxError)
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('network errors are rejected', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(loadPredictionData(options()), TypeError)
})

test('cancellation after health prevents the next request', async (t) => {
  const controller = new AbortController()
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort()
    return json({ status: 'ok' })
  })
  await assert.rejects(loadPredictionData({ ...options(), signal: controller.signal }), { name: 'AbortError' })
  assert.equal(fetchMock.mock.callCount(), 1)
})

const decryptBearer = (header, key) => {
  assert.match(header, /^Bearer [A-Za-z0-9+/]+=*$/)
  const data = Buffer.from(header.slice('Bearer '.length), 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  decipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('utf8')
}

for (const encoding of ['hex', 'base64']) {
  test(`every request carries the AES-256-GCM encrypted bearer token (${encoding} key)`, async (t) => {
    const key = randomBytes(32)
    const headers = []
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      headers.push(init.headers.Authorization)
      return headers.length === 1 ? json({ status: 'ok' }) : json({})
    })
    await loadPredictionData({ ...options(), auth: { token: 'secret-token', key: key.toString(encoding) } })
    assert.equal(headers.length, 2)
    assert.notEqual(headers[0], headers[1])
    for (const header of headers) {
      assert.ok(!header.includes('secret-token'))
      assert.equal(decryptBearer(header, key), 'secret-token')
    }
  })
}

test('no Authorization header is sent without auth settings', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => json({ status: 'ok' }))
  await loadPredictionData(options())
  for (const call of fetchMock.mock.calls) {
    assert.ok(!('Authorization' in call.arguments[1].headers))
  }
})

for (const key of ['', 'too-short', 'a'.repeat(63)]) {
  test(`invalid AES key ${JSON.stringify(key)} rejects without sending a request`, async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json({ status: 'ok' }))
    await assert.rejects(loadPredictionData({ ...options(), auth: { token: 'secret-token', key } }))
    assert.equal(fetchMock.mock.callCount(), 0)
  })
}
