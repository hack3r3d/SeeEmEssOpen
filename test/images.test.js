import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import { join } from 'path';
import express from 'express';
import sharp from 'sharp';
import { createConfig } from '../admin/config.js';
import images, { imageFamily } from '../admin/routes/images.js';

describe('image uploads', () => {
  let server, url, dir;
  before(async () => {
    dir = fs.mkdtempSync(join(os.tmpdir(), 'seeemess-'));
    createConfig({ cmsRoot: dir, publicDir: dir, sections: [{ id: 'news', name: 'News', folder: 'news', tag: 'news' }] });
    const app = express().use(express.json({ limit: '10mb' })).use(images);
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    url = `http://127.0.0.1:${server.address().port}/`;
  });
  after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  const upload = async (filename, width, format) => {
    const buffer = await sharp({ create: { width, height: 100, channels: 3, background: '#c00' } })[format]().toBuffer();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, data: `data:image/${format};base64,${buffer.toString('base64')}` })
    });
    return res.json();
  };

  it('converts to WebP and makes every size, even for small images', async () => {
    const result = await upload('Shot 1.png', 500, 'png');
    assert.strictEqual(result.filename, 'Shot-1.webp');
    assert.strictEqual(result.display, 'Shot-1-800.webp');
    assert.deepStrictEqual(fs.readdirSync(dir).sort(),
      ['Shot-1-400.webp', 'Shot-1-600.webp', 'Shot-1-800.webp', 'Shot-1-thumb.webp', 'Shot-1.webp']);
    assert.strictEqual((await sharp(join(dir, 'Shot-1-400.webp')).metadata()).width, 400);
  });

  it('caps the full image at 2000px', async () => {
    await upload('wide.jpg', 3000, 'jpeg');
    assert.strictEqual((await sharp(join(dir, 'wide.webp')).metadata()).width, 2000);
  });

  it('leaves GIFs as GIFs', async () => {
    const result = await upload('anim.gif', 100, 'gif');
    assert.strictEqual(result.display, 'anim.gif');
  });

  it('finds the whole family from a size name, and deletes it', async () => {
    assert.strictEqual(imageFamily('wide-800.webp')[0], 'wide.webp');
    await fetch(url + 'wide-800.webp', { method: 'DELETE' });
    assert.ok(!fs.readdirSync(dir).some(f => f.startsWith('wide')));
  });
});
