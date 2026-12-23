import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { createConfig } from '../admin/config.js';
import postsRouter from '../admin/routes/posts.js';
import { buildMarkdown, extractUnmanagedFrontmatter, parseFrontmatter } from '../admin/utils/markdown.js';

const post = (title, lede) => `---
title: "${title}"
synopsis: "About ${title}"
date: 2024-01-15
tags: ["post"]
images:
  - src: "${title}.jpg"
    caption: "Caption"
    credit: "Credit"
${lede ? 'lede: true\n' : ''}status: published
location: "Reno"
scorecards:
  - title: "Round 1"
    scores:
      - a: 10
---

Body of ${title}
`;

describe('POST /api/posts/set-lede', () => {
  let root, server;
  const file = name => join(root, 'content', 'blog', 'posts', name);

  before(async () => {
    root = fs.mkdtempSync(join(os.tmpdir(), 'seeemess-'));
    fs.mkdirSync(join(root, 'content', 'blog', 'posts'), { recursive: true });
    fs.writeFileSync(file('old.md'), post('old', true));
    fs.writeFileSync(file('new.md'), post('new', false));
    createConfig({ cmsRoot: root, sections: [{ id: 'posts', name: 'Posts', folder: 'posts', tag: 'post' }] });
    const app = express().use('/api/posts', postsRouter);
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  });

  after(() => {
    server?.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('moves the lede and preserves all other frontmatter on both posts', async () => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/posts/set-lede/posts/new.md`, { method: 'POST' });
    assert.strictEqual(res.status, 200);

    for (const [title, lede] of [['old', undefined], ['new', true]]) {
      const content = fs.readFileSync(file(title + '.md'), 'utf-8');
      const { lede: actualLede, ...rest } = parseFrontmatter(content);
      const { lede: _, ...expected } = parseFrontmatter(post(title, false));
      assert.strictEqual(actualLede, lede);
      assert.deepStrictEqual(rest, expected);
      assert.strictEqual(content.match(/^scorecards:/gm).length, 1);
      assert.ok(content.includes('Body of ' + title));
    }
  });
});

describe('reviewAudio', () => {
  it('is read as a list and survives a save', () => {
    const block = 'reviewAudio:\n  - src: "a/000.mp3"\n    start: 143\n  - src: "a/001.mp3"\n    start: 2';
    const content = `---\ntitle: "T"\nstatus: draft\n${block}\n---\n\nBody`;
    const fm = parseFrontmatter(content);
    assert.deepStrictEqual(fm.reviewAudio, [{ src: 'a/000.mp3', start: '143' }, { src: 'a/001.mp3', start: '2' }]);
    assert.ok(buildMarkdown({ title: 'T', status: 'draft' }, 'Body', extractUnmanagedFrontmatter(content)).includes(block));
  });
});
