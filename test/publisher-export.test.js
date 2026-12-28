const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

function decodeFirstPayload(html) {
    const match = html.match(/decodeB64Json\('([A-Za-z0-9+/=]+)'\)/);
    assert.ok(match, 'export HTML should embed a base64 payload');
    return JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
}

test('publish: same-basename assets never overwrite each other, failed re-publish keeps last good export', async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studioinfinity-export-'));
    const publicDir = path.join(root, 'public');
    for (const dir of ['videos', 'clips', 'thumbs', 'audio', 'exports']) {
        await fs.mkdir(path.join(publicDir, dir), { recursive: true });
    }
    // A FULL clip, a cut clip and a thumbnail all share the basename
    // "shared.mp4" but live in different folders with different content.
    await fs.writeFile(path.join(publicDir, 'videos', 'shared.mp4'), 'FULL-VIDEO');
    await fs.writeFile(path.join(publicDir, 'clips', 'shared.mp4'), 'CUT-VIDEO');
    await fs.writeFile(path.join(publicDir, 'thumbs', 'shared.mp4'), 'THUMBNAIL');
    await fs.writeFile(path.join(publicDir, 'audio', 'theme.mp3'), 'THEME');
    t.after(() => fs.rm(root, { recursive: true, force: true }));

    process.env.DATABASE_PATH = path.join(root, 'test.sqlite');
    const { initDB } = require('../database');
    const db = await initDB();
    const projectId = (await db.get('SELECT id FROM projects ORDER BY id LIMIT 1')).id;
    const insertClip = (uniqueId, name, filepath, thumbnail, bgMusic) => db.run(
        `INSERT INTO clips (unique_id, project_id, name, filepath, thumbnail, duration, start_time, end_time, bg_music)
         VALUES (?, ?, ?, ?, ?, 10, 0, 10, ?)`,
        [uniqueId, projectId, name, filepath, thumbnail, bgMusic]
    );
    await insertClip('clip-a', 'FULL: shared', '/videos/shared.mp4', '/thumbs/shared.mp4', '/audio/theme.mp3');
    await insertClip('clip-b', 'Cut shared', '/clips/shared.mp4', null, '/audio/theme.mp3');

    const { publishProject } = require('../publisher');
    const sequence = [{ id: 'clip-a' }, { id: 'clip-b' }];
    const url = await publishProject(projectId, 'My Story', sequence, publicDir);
    assert.equal(url, `/exports/my_story_${projectId}/index.html`);

    const exportDir = path.join(publicDir, 'exports', `my_story_${projectId}`);
    const html = await fs.readFile(path.join(exportDir, 'index.html'), 'utf8');
    const exportedClips = decodeFirstPayload(html);
    const clipA = exportedClips.find(c => c.unique_id === 'clip-a');
    const clipB = exportedClips.find(c => c.unique_id === 'clip-b');
    assert.ok(clipA && clipB, 'both clips should be in the export payload');

    // Every asset got its own file, and each file holds its own source bytes.
    assert.notEqual(clipA.filepath, clipB.filepath);
    assert.notEqual(clipA.thumbnail, clipA.filepath);
    assert.notEqual(clipA.thumbnail, clipB.filepath);
    assert.equal(await fs.readFile(path.join(exportDir, clipA.filepath), 'utf8'), 'FULL-VIDEO');
    assert.equal(await fs.readFile(path.join(exportDir, clipB.filepath), 'utf8'), 'CUT-VIDEO');
    assert.equal(await fs.readFile(path.join(exportDir, clipA.thumbnail), 'utf8'), 'THUMBNAIL');

    // The shared bg-music file is copied once and shared by both clips.
    assert.equal(clipA.bg_music, 'audio/theme.mp3');
    assert.equal(clipB.bg_music, 'audio/theme.mp3');
    assert.equal(await fs.readFile(path.join(exportDir, 'audio', 'theme.mp3'), 'utf8'), 'THEME');

    // No temp build/previous dirs are left behind after a successful publish.
    const exportsEntries = await fs.readdir(path.join(publicDir, 'exports'));
    assert.deepEqual(exportsEntries.filter(e => e.startsWith('.')), []);

    // A re-publish that fails (a source file vanished) must not destroy the
    // last good export.
    const goodHtml = html;
    await fs.rm(path.join(publicDir, 'clips', 'shared.mp4'));
    await assert.rejects(() => publishProject(projectId, 'My Story', sequence, publicDir));
    assert.equal(await fs.readFile(path.join(exportDir, 'index.html'), 'utf8'), goodHtml);
    assert.equal(await fs.readFile(path.join(exportDir, clipA.filepath), 'utf8'), 'FULL-VIDEO');
    const afterFailure = await fs.readdir(path.join(publicDir, 'exports'));
    assert.deepEqual(afterFailure.filter(e => e.startsWith('.')), []);

    // Restoring the source makes the next publish succeed again (swap path).
    await fs.writeFile(path.join(publicDir, 'clips', 'shared.mp4'), 'CUT-VIDEO-V2');
    await publishProject(projectId, 'My Story', sequence, publicDir);
    const html2 = await fs.readFile(path.join(exportDir, 'index.html'), 'utf8');
    const clipB2 = decodeFirstPayload(html2).find(c => c.unique_id === 'clip-b');
    assert.equal(await fs.readFile(path.join(exportDir, clipB2.filepath), 'utf8'), 'CUT-VIDEO-V2');
});
