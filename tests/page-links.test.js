const test = require('node:test');
const assert = require('node:assert');
const { extractLinks, restoreLinks, resolveLinks } = require('../lib/page-links');
const { cleanAndFormatContent } = require('../lib/llm');
const { chunkText } = require('../lib/rag');

const hrefs = (text) => [...extractLinks(text).values()].map(l => l.href);

// Pretend to be the AI provider, so no key or network is needed
async function cleanWith(aiAnswer, content, options) {
    const realFetch = global.fetch;
    const savedKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    let prompt = '';
    global.fetch = async (url, request) => {
        prompt = JSON.parse(request.body).messages[1].content;
        return new Response(JSON.stringify({ choices: [{ message: { content: aiAnswer } }] }));
    };
    try {
        return { prompt, result: await cleanAndFormatContent(content, { openaiApiKey: 'test-key-for-unit-test' }, options), sent: () => prompt };
    } finally {
        global.fetch = realFetch;
        if (savedKey !== undefined) process.env.GEMINI_API_KEY = savedKey;
    }
}

test('links the AI drops while summarising are put back', async () => {
    const page = 'We do [audits](/audits). [Read more](/case-studies/big-shop) or [book](https://cal.example.com/me).';
    const { result, sent } = await cleanWith('We do [audits](https://a.com/audits).', page, { baseUrl: 'https://a.com/services' });
    assert.match(sent(), /https:\/\/a\.com\/audits/);
    assert.deepStrictEqual(hrefs(result).sort(), ['https://a.com/audits', 'https://a.com/case-studies/big-shop', 'https://cal.example.com/me']);
    assert.match(result, /- \[Read more: big shop\]\(https:\/\/a\.com\/case-studies\/big-shop\)/);
});

test('text stays the same when the AI kept every link', () => {
    assert.strictEqual(restoreLinks('[A](https://a.com/x/)', 'See [A](https://a.com/x)'), 'See [A](https://a.com/x)');
});

test('made-up and cut-off links are removed', () => {
    assert.strictEqual(restoreLinks('Hello', 'Hello [shop](https://fake.com)'), 'Hello shop');
    assert.strictEqual(restoreLinks('[A](https://a.com/long)', 'Go [A](https://a.com/lo'), 'Go A\n\n## Links on this page\n- [A](https://a.com/long)');
});

test('home page link is not confused with a deeper page', () => {
    assert.deepStrictEqual(hrefs(restoreLinks('[Home](https://a.com/) [X](https://a.com/x)', '[X](https://a.com/x)')), ['https://a.com/x', 'https://a.com/']);
});

test('picture links count, pictures and page anchors do not', () => {
    const page = '![logo](https://a.com/logo.png) [![Shoes](https://a.com/s.png)](/shoes "Shop") [Top](#top) [Mail](mailto:x@a.com)';
    assert.deepStrictEqual([...extractLinks(resolveLinks(page, 'https://a.com')).values()], [{ label: 'Shoes', href: 'https://a.com/shoes' }]);
});

test('chunks never contain half a link', () => {
    const urls = Array.from({ length: 60 }, (_, i) => `https://example.com/section-${i}/a-rather-long-page-address-${i}`);
    for (const text of [urls.map((u, i) => `[Page ${i}](${u})`).join(' and '), urls.map((u, i) => `- [Page ${i}](${u})`).join('\n'), urls.join(' ')]) {
        const chunks = chunkText(text);
        const found = new Set(chunks.flatMap(hrefs));
        assert.deepStrictEqual([...found].sort(), [...urls].sort());
    }
    assert.strictEqual(chunkText('x'.repeat(5000)).length, 6);
    assert.ok(chunkText(`[a](https://a.com/${'y'.repeat(4000)})`).length > 1);
});

test('large or broken pages are processed quickly', () => {
    const started = Date.now();
    for (const text of ['['.repeat(50000), '![a]('.repeat(10000), '[a](https://a.com/b) text '.repeat(4000)]) {
        restoreLinks(text, text);
        chunkText(text);
    }
    assert.ok(Date.now() - started < 3000);
});
