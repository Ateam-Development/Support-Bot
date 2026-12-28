const test = require('node:test');
const assert = require('node:assert');
const { splitLinks } = require('../lib/links');
const { buildSystemPrompt } = require('../lib/llm');

const links = (text, options) => splitLinks(text, options).filter(p => p.href).map(p => p.href);

test('finds bare links and leaves sentence punctuation out', () => {
    assert.deepStrictEqual(splitLinks('See https://a.com/x. Thanks'), [
        { text: 'See ' }, { text: 'https://a.com/x', href: 'https://a.com/x' }, { text: '. Thanks' }
    ]);
    assert.deepStrictEqual(links('(www.a.com/b), https://a.com/w_(x)'), ['https://www.a.com/b', 'https://a.com/w_(x)']);
});

test('markdown links work only when allowed', () => {
    assert.deepStrictEqual(splitLinks('Go [Here](https://a.com/p).', { markdown: true }), [
        { text: 'Go ' }, { text: 'Here', href: 'https://a.com/p' }, { text: '.' }
    ]);
    assert.strictEqual(splitLinks('[Bank](https://evil.com)').map(p => p.text).join(''), '[Bank](https://evil.com)');
});

test('never links unsafe addresses and tolerates empty text', () => {
    assert.deepStrictEqual(links('[x](javascript:alert(1)) javascript:alert(1)', { markdown: true }), []);
    assert.deepStrictEqual(splitLinks(undefined), []);
    assert.deepStrictEqual(links('https://'), []);
});

test('AI prompt carries page links and link rules', () => {
    const prompt = buildSystemPrompt({ contextChunks: [{ content: '[Audits]\nPage link: https://a.com/audits\nFree audits' }] });
    assert.match(prompt, /Page link: https:\/\/a\.com\/audits/);
    assert.match(prompt, /Never invent, guess or change an address/);
});

test('long hostile messages do not freeze the page', () => {
    const started = Date.now();
    splitLinks('https://a' + ')'.repeat(20000), { markdown: true });
    splitLinks('['.repeat(20000), { markdown: true });
    assert.ok(Date.now() - started < 500);
});
