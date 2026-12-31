const test = require('node:test');
const assert = require('node:assert');
const { generateMultiProviderCompletion, buildSystemPrompt } = require('../lib/llm');
const { generateChatCompletion } = require('../lib/gemini');

const KEY = 'test-key-for-unit-test';
const contextChunks = [{ content: '[Hours]\nOpen 9 to 5.' }];

// Pretend to be every AI provider and record what the app sends
async function requestSentBy(run) {
    const realFetch = global.fetch;
    let sent;
    global.fetch = async (url, options) => {
        sent = JSON.parse(options.body);
        return new Response(JSON.stringify({
            choices: [{ message: { content: 'ok' } }],
            candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }]
        }), { headers: { 'Content-Type': 'application/json' } });
    };
    try {
        assert.strictEqual(await run(), 'ok');
        return sent;
    } finally {
        global.fetch = realFetch;
    }
}

test('the prompt says so when nothing was found in the knowledge', () => {
    assert.match(buildSystemPrompt({ contextChunks: [] }), /search found nothing/);
    const found = buildSystemPrompt({ contextChunks });
    assert.match(found, /Open 9 to 5/);
    assert.doesNotMatch(found, /search found nothing/);
});

test('every provider gets the answer rules and a low temperature', async () => {
    for (const provider of ['openai', 'mistral']) {
        const sent = await requestSentBy(() => generateMultiProviderCompletion({
            chatbot: { provider, [`${provider}ApiKey`]: KEY }, userMessage: 'hi', contextChunks
        }));
        assert.strictEqual(sent.temperature, 0.2);
        assert.match(sent.messages[0].content, /ANSWER RULES/);
        assert.strictEqual(sent.messages[0].role, 'system');
    }
});

test('Gemini gets the rules as a real system instruction, not as a chat message', async () => {
    const history = [{ role: 'assistant', content: 'Welcome!' }, { role: 'user', content: 'hello' }, { role: 'assistant', content: 'Hi!' }];
    const requests = [
        () => generateMultiProviderCompletion({ chatbot: { provider: 'gemini', geminiApiKey: KEY }, history, userMessage: 'hours?', contextChunks }),
        () => generateChatCompletion({ customApiKey: KEY, history, userMessage: 'hours?', contextChunks })
    ];
    for (const run of requests) {
        const sent = await requestSentBy(run);
        const system = JSON.stringify(sent.systemInstruction);
        assert.match(system, /ANSWER RULES/);
        assert.match(system, /Open 9 to 5/);
        assert.strictEqual(sent.generationConfig.temperature, 0.2);
        assert.deepStrictEqual(sent.contents.map(c => c.parts[0].text), ['hello', 'Hi!', 'hours?']);
    }
});
