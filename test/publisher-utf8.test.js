const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { generateHTMLTemplate } = require('../publisher');

test('exported player decodes base64 payloads as UTF-8, not Latin-1', () => {
    const clips = [{ id: 'clip-1', unique_id: 'clip-1', name: 'Café 🎬 ਪੰਜਾਬੀ' }];
    const sequence = [{ id: 'clip-1', label: 'Café 🎬 ਪੰਜਾਬੀ' }];
    const html = generateHTMLTemplate('Título Café 🎬', '#3b82f6', clips, {}, sequence, [], 1);

    assert.doesNotMatch(html, /JSON\.parse\(atob\(/);
    assert.match(html, /decodeB64Json/);
    assert.match(html, /TextDecoder\('utf-8'\)/);

    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(inlineScript);
    assert.doesNotThrow(() => new vm.Script(inlineScript[1]));

    // Run the player's inline script with a Vue stub and read back the
    // decoded payloads: non-ASCII text must round-trip exactly.
    const context = {
        Vue: { createApp: () => ({ mount: () => {} }) },
        TextDecoder,
        Uint8Array,
        atob,
        console,
        __out: null
    };
    vm.createContext(context);
    new vm.Script(`${inlineScript[1]}\n;__out = { CLIPS, BLOCKS, PLAYLIST, INIT_STATE };`).runInContext(context);

    assert.equal(context.__out.CLIPS[0].name, 'Café 🎬 ਪੰਜਾਬੀ');
    assert.equal(context.__out.PLAYLIST[0].label, 'Café 🎬 ਪੰਜਾਬੀ');
    assert.equal(JSON.stringify(context.__out.BLOCKS), '[]');
    assert.equal(JSON.stringify(context.__out.INIT_STATE), '{}');
});
