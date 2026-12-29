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

test('answers only keep links that really exist in the knowledge', async () => {
    const { verifyAnswerLinks } = require('../lib/page-links');
    const known = extractLinks('[Home](https://a.com/) [Services](https://a.com/services/) https://b.org/x');
    const check = (answer) => verifyAnswerLinks(answer, known);

    // The reported bug: a guessed page that is a 404
    assert.strictEqual(check('See our [Partners page](https://a.com/partners/).'), 'See our Partners page.');
    assert.strictEqual(check('See https://a.com/partners/.'), 'See https://a.com/.');
    assert.strictEqual(check('[https://a.com/partners/](https://a.com/partners/)'), 'https://a.com/');
    assert.strictEqual(check('Go (https://fake.com/x) now'), 'Go now');
    // Real links stay, in their stored spelling
    assert.strictEqual(check('[Services](http://www.a.com/services) and https://b.org/x!'), '[Services](https://a.com/services/) and https://b.org/x!');
    assert.strictEqual(check('No links.\n\n- [mail](mailto:x@a.com)'), 'No links.\n\n- [mail](mailto:x@a.com)');
});

test('invented links are removed from AI chat answers', async () => {
    const { generateMultiProviderCompletion } = require('../lib/llm');
    const realFetch = global.fetch;
    global.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '[Audits](https://a.com/audits) [Partners](https://a.com/partners) [Book](https://cal.com/me)' } }] }));
    try {
        const answer = await generateMultiProviderCompletion({
            chatbot: { provider: 'openai', openaiApiKey: 'test-key-for-unit-test', systemMessage: 'Booking: https://cal.com/me' },
            userMessage: 'partners?',
            contextChunks: [{ content: '[Audits]\nPage link: https://a.com/audits\nFree audits' }]
        });
        assert.strictEqual(answer, '[Audits](https://a.com/audits) Partners [Book](https://cal.com/me)');
    } finally {
        global.fetch = realFetch;
    }
});

test('links to missing pages are dropped when importing, unclear ones stay', async () => {
    const { dropDeadLinks } = require('../lib/page-links');
    const realFetch = global.fetch;
    const asked = [];
    global.fetch = async (url) => {
        asked.push(url);
        if (url.endsWith('/slow')) throw new Error('timeout');
        return new Response('', { status: url.endsWith('/gone') ? 404 : url.endsWith('/private') ? 403 : 200 });
    };
    try {
        const page = '[Gone](https://a.com/gone) [Ok](https://a.com/ok) [Private](https://a.com/private) [Slow](https://a.com/slow) [Other](https://b.com/gone)';
        assert.strictEqual(await dropDeadLinks(page, 'https://a.com/'), page.replace('[Gone](https://a.com/gone)', 'Gone'));
        assert.ok(!asked.some(u => u.includes('b.com')));
    } finally {
        global.fetch = realFetch;
    }
});
