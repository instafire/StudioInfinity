const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const express = require('express');

test('GET /api/audio lists only audio files, sorted, with URL-encoded paths', async (t) => {
    const publicDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studioinfinity-audio-'));
    const audioDir = path.join(publicDir, 'audio');
    await fs.mkdir(audioDir, { recursive: true });
    await fs.writeFile(path.join(audioDir, '.gitkeep'), '');
    await fs.writeFile(path.join(audioDir, 'notes.txt'), 'not audio');
    await fs.writeFile(path.join(audioDir, 'zeta.mp3'), '');
    await fs.writeFile(path.join(audioDir, 'my song.mp3'), '');
    await fs.writeFile(path.join(audioDir, 'Alpha.WAV'), '');
    await fs.mkdir(path.join(audioDir, 'folder.mp3'));
    t.after(() => fs.rm(publicDir, { recursive: true, force: true }));

    const uploadStub = { single: () => (req, res, next) => next() };
    const app = express();
    app.use('/api', require('../routes')(uploadStub, publicDir));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    t.after(() => server.close());

    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/audio`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.deepEqual(body, [
        { name: 'Alpha.WAV', path: '/audio/Alpha.WAV' },
        { name: 'my song.mp3', path: '/audio/my%20song.mp3' },
        { name: 'zeta.mp3', path: '/audio/zeta.mp3' }
    ]);
});
