import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { createConfig } from '../admin/config.js';
import postsRouter from '../admin/routes/posts.js';
import publishRouter, { publishChangesHandler } from '../admin/routes/publish.js';
import { parseFrontmatter } from '../admin/utils/markdown.js';

const post = (title, extra = '') => `---
title: "${title}"
synopsis: "s"
date: 2024-01-15
tags: ["palestine"]
${extra}status: draft
location: "Reno"
---

Body
`;

describe('review sections', () => {
  let root, server;
  const file = name => join(root, 'content', 'blog', name);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf-8' });
  const send = async (path, body = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return [res.status, await res.json()];
  };

  before(async () => {
    root = fs.mkdtempSync(join(os.tmpdir(), 'seeemess-'));
    fs.mkdirSync(file('news'), { recursive: true });
    fs.mkdirSync(file('radio'));
    fs.mkdirSync(join(root, 'public'));
    fs.writeFileSync(join(root, 'public', 'a.txt'), 'a');
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.com');
    git('add', 'public');
    git('commit', '-q', '-m', 'first');
    createConfig({
      cmsRoot: root,
      deployCommand: 'git status',
      sections: [
        { id: 'news', name: 'News', folder: 'news', tag: 'news' },
        { id: 'radio', name: 'Radio', folder: 'radio', tag: 'radio', review: true }
      ]
    });
    const app = express().use(express.json()).use('/api/posts', postsRouter).use('/api/publish', publishRouter);
    app.post('/api/publish-changes', publishChangesHandler);
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  });

  beforeEach(() => fs.writeFileSync(file('radio/item-1.md'), post('Road closed', 'lede: true\n')));

  after(() => {
    server?.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('refuses to publish a post in a review section', async () => {
    const [status] = await send('publish/radio/item-1.md');
    assert.strictEqual(status, 403);
    assert.strictEqual(parseFrontmatter(fs.readFileSync(file('radio/item-1.md'), 'utf-8')).status, 'draft');
  });

  it('leaves review sections out of Publish Changes', async () => {
    fs.writeFileSync(file('news/other.md'), post('Other'));
    const [status, result] = await send('publish-changes');
    assert.strictEqual(status, 200, result.error);
    assert.strictEqual(git('ls-files', 'content').trim(), 'content/blog/news/other.md');
  });

  it('publishes changes when git ignores the review folder', async () => {
    fs.writeFileSync(join(root, '.gitignore'), 'content/blog/radio/\n');
    fs.writeFileSync(file('news/lead.md'), post('Lead', 'lede: true\n'));
    try {
      const [status, result] = await send('publish-changes');
      assert.strictEqual(status, 200, result.error);
      const files = git('ls-tree', '-r', '--name-only', 'main');
      assert.match(files, /news\/lead\.md/);
      assert.doesNotMatch(files, /radio/);
    } finally {
      fs.rmSync(join(root, '.gitignore'));
    }
  });

  it('moves a post to a section as a draft named after its title', async () => {
    const [status, result] = await send('posts/move/radio/item-1.md', { section: 'news' });
    assert.deepStrictEqual([status, result], [200, { success: true, path: 'news/road-closed.md', section: 'news' }]);
    assert.ok(!fs.existsSync(file('radio/item-1.md')));
    const moved = parseFrontmatter(fs.readFileSync(file('news/road-closed.md'), 'utf-8'));
    assert.deepStrictEqual(moved.tags, ['palestine', 'news']);
    assert.strictEqual(moved.status, 'draft');
    assert.strictEqual(moved.location, 'Reno');
    assert.strictEqual(moved.lede, undefined);
  });

  it('does not overwrite a post, or move to an unknown section', async () => {
    fs.writeFileSync(file('news/road-closed.md'), 'mine');
    assert.strictEqual((await send('posts/move/radio/item-1.md', { section: 'news' }))[0], 409);
    assert.strictEqual(fs.readFileSync(file('news/road-closed.md'), 'utf-8'), 'mine');
    assert.strictEqual((await send('posts/move/radio/item-1.md', { section: 'nope' }))[0], 400);
    assert.ok(fs.existsSync(file('radio/item-1.md')));
  });

  it('does not run shell code from a title when publishing', async () => {
    const title = '$(touch pwned) `touch pwned` "quoted"';
    fs.writeFileSync(file('news/odd.md'), post(title.replace(/"/g, '\\"')));
    const [status, result] = await send('publish/news/odd.md');
    assert.strictEqual(status, 200, result.error);
    assert.ok(!fs.existsSync(join(root, 'pwned')));
    assert.ok(git('log', '--format=%s').includes('Publish: ' + title));
  });
});
