const test = require('node:test');
const assert = require('node:assert');

// In-memory stand-in for Firestore that, like the real one, rejects writes that are too large
const MAX_NUMBERS_PER_WRITE = 3072 * 2 * 14;
const stored = new Map();
let failOnWrite = Infinity;
let writes = 0;
let ids = 0;

const matching = (field, value) => [...stored].filter(([, d]) => d[field] === value)
    .map(([id, d]) => ({ id, ref: { id }, data: () => d }));
const query = (field, value, max = Infinity) => ({
    limit: (n) => query(field, value, n),
    get: async () => {
        const docs = matching(field, value).slice(0, max);
        return { docs, size: docs.length, empty: docs.length === 0 };
    }
});
const firestore = {
    collection: () => ({ doc: () => ({ id: `chunk-${++ids}` }), where: (field, op, value) => query(field, value) }),
    batch: () => {
        const sets = [];
        const deletes = [];
        return {
            set: (ref, data) => sets.push([ref.id, data]),
            delete: (ref) => deletes.push(ref.id),
            commit: async () => {
                const numbers = sets.flatMap(([, d]) => Object.values(d.embeddings)).reduce((sum, v) => sum + v.length, 0);
                if (numbers + deletes.length * 3072 > MAX_NUMBERS_PER_WRITE) throw new Error('Transaction too big');
                if (sets.length && ++writes >= failOnWrite) throw new Error('Database unavailable');
                sets.forEach(([id, data]) => stored.set(id, data));
                deletes.forEach(id => stored.delete(id));
            }
        };
    }
};
const admin = { firestore: { FieldValue: { serverTimestamp: () => 'now' } } };
const adminPath = require.resolve('../lib/firebase-admin');
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { getFirestore: () => firestore, admin } };
delete process.env.PINECONE_API_KEY;

const { refreshKnowledgeIndex, hasKnowledgeIndex, chunkText } = require('../lib/rag');

const content = Array.from({ length: 900 }, (_, i) => `Sentence number ${i} explains one of the many union health benefits.`).join(' ');
const item = { id: 'k1', chatbotId: 'bot', content };
const chatbot = { id: 'bot', provider: 'gemini', geminiApiKey: 'test-key-for-unit-test' };

test.beforeEach(() => {
    stored.clear();
    writes = 0;
    failOnWrite = Infinity;
    global.fetch = async () => new Response(JSON.stringify({ embedding: { values: new Array(3072).fill(0.1) } }));
});

test('a big page is indexed completely and in order', async () => {
    assert.deepStrictEqual(await refreshKnowledgeIndex(item, { chatbot }), { indexed: true });
    assert.ok(stored.size > 60);
    assert.deepStrictEqual([...stored.values()].map(d => d.content), chunkText(content));
    assert.ok([...stored.values()].every(d => d.embeddings.primary.length === 3072));
});

test('indexing again replaces the old pieces', async () => {
    await refreshKnowledgeIndex(item, { chatbot });
    await refreshKnowledgeIndex({ ...item, content: 'Short text.' }, { chatbot });
    assert.deepStrictEqual([...stored.values()].map(d => d.content), ['Short text.']);
});

test('a failure is reported and leaves no half index behind', async () => {
    failOnWrite = 3;
    const result = await refreshKnowledgeIndex(item, { chatbot });
    assert.strictEqual(result.indexed, false);
    assert.match(result.warning, /save it again/);
    assert.strictEqual(await hasKnowledgeIndex('k1'), false);
});

test('a busy AI provider is asked again', async () => {
    let calls = 0;
    const ok = global.fetch;
    global.fetch = async (...args) => (++calls === 1 ? new Response('', { status: 429 }) : ok(...args));
    await refreshKnowledgeIndex({ ...item, content: 'Short text.' }, { chatbot });
    assert.strictEqual(calls, 2);
    assert.strictEqual([...stored.values()][0].embeddings.primary.length, 3072);
});
