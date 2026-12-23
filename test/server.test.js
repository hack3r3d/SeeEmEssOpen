import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import express from 'express';
import { sameOriginOnly } from '../admin/server.js';

describe('sameOriginOnly', () => {
  let server, host;
  before(async () => {
    const app = express().use(sameOriginOnly).all('/', (req, res) => res.send('ok'));
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    host = `127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  const status = async (method, origin) =>
    (await fetch(`http://${host}/`, { method, headers: origin ? { Origin: origin } : {} })).status;

  it('refuses changes from another site', async () => {
    for (const origin of ['https://evil.example', 'null', `http://${host}.evil.example`]) {
      assert.strictEqual(await status('POST', origin), 403, origin);
      assert.strictEqual(await status('DELETE', origin), 403, origin);
    }
  });

  it('allows the admin itself, tools without an Origin, and reading', async () => {
    assert.strictEqual(await status('POST', `http://${host}`), 200);
    assert.strictEqual(await status('POST', `https://${host}`), 200);
    assert.strictEqual(await status('POST'), 200);
    assert.strictEqual(await status('GET', 'https://evil.example'), 200);
  });
});
