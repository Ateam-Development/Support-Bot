/**
 * RAG (Retrieval-Augmented Generation) Implementation
 * Semantic Chunking, Multi-Provider Vector Embeddings (Gemini, OpenAI, Mistral),
 * Pinecone Vector Database & In-Memory Fallbacks
 */

const { getFirestore, admin } = require('./firebase-admin');
const { linkSnapper, extractLinks, verifyAnswerLinks } = require('./page-links');
const { isPineconeConfigured, upsertPinecone, queryPinecone, deletePineconeByKnowledgeId } = require('./pinecone');

/**
 * Split text into semantic chunks (~1000 chars, 200 overlap) breaking at natural boundaries
 * @param {string} text
 * @param {number} chunkSize
 * @param {number} overlap
 * @returns {string[]}
 */
function chunkText(text, chunkSize = 1000, overlap = 200) {
    if (!text || typeof text !== 'string') return [];
    text = text.replace(/\r\n/g, '\n');
    const chunks = [];
    const outsideLink = linkSnapper(text);
    let start = 0;

    while (start < text.length) {
        let end = start + chunkSize;
        if (end < text.length) {
            const lookback = text.substring(Math.max(start, end - 150), end);
            const boundaryIndex = Math.max(
                lookback.lastIndexOf('\n\n'),
                lookback.lastIndexOf('\n'),
                lookback.lastIndexOf('. '),
                lookback.lastIndexOf('? '),
                lookback.lastIndexOf('! ')
            );

            if (boundaryIndex !== -1) {
                const lookbackStart = Math.max(start, end - 150);
                end = (lookback.charAt(boundaryIndex) === '\n')
                    ? lookbackStart + boundaryIndex
                    : lookbackStart + boundaryIndex + 1;
            }

            // A link cut in half would give the AI a wrong address
            const beforeLink = outsideLink(end);
            if (beforeLink > start + overlap) end = beforeLink;
        } else {
            end = text.length;
        }

        const chunk = text.substring(start, end).trim();
        if (chunk) chunks.push(chunk);

        if (end >= text.length) break;
        const next = outsideLink(end - overlap);
        start = next > start ? next : end - overlap;
    }

    return chunks;
}

/**
 * Generate a deterministic dense vector embedding using hashing & n-gram feature projections.
 * Guarantees that every chunk and text query ALWAYS produces a valid unit-normalized float vector
 * even when no external LLM API key is present or when API quota is exhausted.
 * @param {string} text
 * @param {number} dimension
 * @returns {number[]}
 */
function generateDeterministicEmbedding(text, dimension = 768) {
    if (!text || !text.trim()) {
        const vec = new Array(dimension).fill(0);
        vec[0] = 1.0;
        return vec;
    }

    const vector = new Array(dimension).fill(0);
    const cleaned = text.toLowerCase().replace(/[^\w\s]/g, ' ');
    const words = cleaned.split(/\s+/).filter(Boolean);

    // 1. Hash word unigrams & bigrams
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        let hash = 5381;
        for (let j = 0; j < word.length; j++) {
            hash = ((hash << 5) + hash) + word.charCodeAt(j);
            hash = hash & hash;
        }

        const idx = Math.abs(hash) % dimension;
        vector[idx] += 1.0;

        if (i < words.length - 1) {
            const bigram = word + '_' + words[i + 1];
            let biHash = 5381;
            for (let j = 0; j < bigram.length; j++) {
                biHash = ((biHash << 5) + biHash) + bigram.charCodeAt(j);
                biHash = biHash & biHash;
            }
            const biIdx = Math.abs(biHash) % dimension;
            vector[biIdx] += 1.5;
        }
    }

    // 2. Character trigrams for morphological robustness
    for (let i = 0; i < cleaned.length - 2; i += 2) {
        const trigram = cleaned.substring(i, i + 3);
        let triHash = 0;
        for (let j = 0; j < trigram.length; j++) {
            triHash = ((triHash << 5) - triHash) + trigram.charCodeAt(j);
            triHash |= 0;
        }
        const triIdx = Math.abs(triHash) % dimension;
        vector[triIdx] += 0.5;
    }

    // 3. Normalize to unit vector (L2 norm) for cosine similarity & Pinecone
    let norm = 0;
    for (let i = 0; i < dimension; i++) {
        norm += vector[i] * vector[i];
    }

    norm = Math.sqrt(norm);
    if (norm > 0) {
        for (let i = 0; i < dimension; i++) {
            vector[i] = parseFloat((vector[i] / norm).toFixed(6));
        }
    } else {
        vector[0] = 1.0;
    }

    return vector;
}

/**
 * fetch that waits and tries again when the provider is busy or limits the request rate
 */
async function fetchWithRetry(url, options, retries = 3) {
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url, options);
        if ((response.status !== 429 && response.status < 500) || attempt >= retries) return response;
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
    }
}

/**
 * Get vector embedding for a text string using multi-provider support with automatic fallback
 * @param {string} text
 * @param {object|string} providerOrChatbot - Provider string or Chatbot object
 * @param {string} customApiKey - Optional custom API key
 * @returns {Promise<number[]>}
 */
async function getEmbedding(text, providerOrChatbot = 'gemini', customApiKey = null) {
    if (!text || !text.trim()) return generateDeterministicEmbedding('', 768);

    let chatbot = {};
    let provider = 'gemini';

    if (typeof providerOrChatbot === 'object' && providerOrChatbot !== null) {
        chatbot = providerOrChatbot;
        provider = (chatbot.provider || chatbot.model || 'gemini').toLowerCase();
    } else if (typeof providerOrChatbot === 'string') {
        provider = providerOrChatbot.toLowerCase();
    }

    if (provider.startsWith('gpt') || provider === 'chatgpt') provider = 'openai';

    // Provider 1: Gemini
    const geminiKey = customApiKey || chatbot.geminiApiKey || process.env.GEMINI_API_KEY;
    if (provider === 'gemini' && geminiKey && geminiKey.trim().length > 5 && !geminiKey.startsWith('your_')) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${geminiKey.trim()}`;
            const response = await fetchWithRetry(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    content: { parts: [{ text }] }
                })
            });

            if (response.ok) {
                const data = await response.json();
                if (data.embedding?.values) return data.embedding.values;
            }
        } catch (err) {
            console.warn('[RAG-EMBED] Gemini embedding failed, attempting fallback:', err.message);
        }
    }

    // Provider 2: Mistral
    const mistralKey = customApiKey || chatbot.mistralApiKey || process.env.MISTRAL_API_KEY;
    if (mistralKey && mistralKey.trim().length > 5 && !mistralKey.startsWith('your_')) {
        try {
            const response = await fetchWithRetry('https://api.mistral.ai/v1/embeddings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${mistralKey.trim()}`
                },
                body: JSON.stringify({
                    input: [text],
                    model: 'mistral-embed'
                })
            });

            if (response.ok) {
                const data = await response.json();
                if (data.data?.[0]?.embedding) return data.data[0].embedding;
            } else {
                const errText = await response.text().catch(() => '');
                console.warn(`[RAG-EMBED] Mistral embedding failed (${response.status}):`, errText);
            }
        } catch (err) {
            console.warn('[RAG-EMBED] Mistral embedding exception, attempting fallback:', err.message);
        }
    }

    // Provider 3: OpenAI
    const openAiKey = customApiKey || chatbot.openaiApiKey || process.env.OPENAI_API_KEY;
    if (openAiKey && openAiKey.trim().length > 5 && !openAiKey.startsWith('your_')) {
        try {
            const response = await fetchWithRetry('https://api.openai.com/v1/embeddings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${openAiKey.trim()}`
                },
                body: JSON.stringify({
                    input: text,
                    model: 'text-embedding-3-small'
                })
            });

            if (response.ok) {
                const data = await response.json();
                if (data.data?.[0]?.embedding) return data.data[0].embedding;
            }
        } catch (err) {
            console.warn('[RAG-EMBED] OpenAI embedding failed, attempting fallback:', err.message);
        }
    }

    // Final Attempt: Gemini default if any key available
    if (geminiKey && geminiKey.trim().length > 5 && !geminiKey.startsWith('your_')) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${geminiKey.trim()}`;
            const response = await fetchWithRetry(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: { parts: [{ text }] } })
            });
            if (response.ok) {
                const data = await response.json();
                if (data.embedding?.values) return data.embedding.values;
            }
        } catch (e) {
            // ignore
        }
    }

    // Universal Fallback: Deterministic Dense Vector Embedding
    // Guarantees Pinecone always receives valid vectors and saves all chunks without dropping data
    console.log('[RAG-EMBED] Generating deterministic dense vector embedding for Pinecone...');
    return generateDeterministicEmbedding(text, 768);
}

/**
 * Calculate Cosine Similarity between two numerical vectors
 */
function cosineSimilarity(vecA, vecB) {
    if (!vecA || !vecB || vecA.length !== vecB.length || vecA.length === 0) return 0;

    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }

    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

const CHUNKS_PER_WRITE = 5;

/**
 * Index a knowledge document by chunking, generating embeddings, and storing in Firestore & Pinecone
 * @param {object} knowledgeItem - Document from `knowledge` collection
 * @param {object} options - Optional { chatbot, provider, apiKey }
 */
async function indexKnowledgeItem(knowledgeItem, options = {}) {
    if (!knowledgeItem || !knowledgeItem.content) return;

    const firestore = getFirestore();
    const { id: knowledgeId, chatbotId, content } = knowledgeItem;

    // Load chatbot configuration if not provided in options
    let chatbot = options.chatbot || {};
    if (!chatbot.id && chatbotId) {
        try {
            const chatbotDoc = await firestore.collection('chatbots').doc(chatbotId).get();
            if (chatbotDoc.exists) {
                chatbot = { id: chatbotDoc.id, ...chatbotDoc.data() };
            }
        } catch (e) {
            console.warn('[RAG-INDEX] Could not load chatbot config from DB:', e.message);
        }
    }

    const apiKey = options.apiKey || null;

    // 1. Chunk content
    const chunks = chunkText(content, 1000, 200);
    if (chunks.length === 0) return;

    console.log(`[RAG-INDEX] Indexing knowledgeId=${knowledgeId} for chatbotId=${chatbotId} into ${chunks.length} chunks.`);

    // 2. Generate embeddings, a few at a time to stay inside provider rate limits
    const embeddings = new Array(chunks.length);
    let nextChunk = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
        while (nextChunk < chunks.length) {
            const i = nextChunk++;
            embeddings[i] = await getEmbedding(chunks[i], chatbot, apiKey);
        }
    }));

    const sizes = new Set(embeddings.map(e => e.length));
    if (sizes.size > 1) {
        console.warn(`[RAG-INDEX] knowledgeId=${knowledgeId} has mixed vector sizes (${[...sizes].join(', ')}): the provider failed for some chunks.`);
    }

    // 3. Save in small groups. Vectors are large, and Firestore rejects one write with too many of them
    try {
        for (let start = 0; start < chunks.length; start += CHUNKS_PER_WRITE) {
            const batch = firestore.batch();
            const pineconeVectors = [];

            chunks.slice(start, start + CHUNKS_PER_WRITE).forEach((chunkContent, offset) => {
                const embedding = embeddings[start + offset];
                const chunkRef = firestore.collection('knowledge_chunks').doc();
                batch.set(chunkRef, {
                    id: chunkRef.id,
                    chatbotId,
                    knowledgeId,
                    content: chunkContent,
                    embeddings: { primary: embedding },
                    createdAt: admin.firestore.FieldValue.serverTimestamp()
                });
                pineconeVectors.push({
                    id: chunkRef.id,
                    values: embedding,
                    metadata: { chatbotId, knowledgeId, content: chunkContent.substring(0, 1000) }
                });
            });

            await batch.commit();
            if (isPineconeConfigured()) await upsertPinecone(pineconeVectors);
        }
    } catch (err) {
        // Half an index would hide the missing part: without chunks, the full text is still searched by keyword
        await deleteKnowledgeItemIndex(knowledgeId).catch(cleanupErr =>
            console.error('[RAG-INDEX] Could not remove the unfinished index:', cleanupErr.message));
        throw err;
    } finally {
        clearChunkCache(chatbotId);
    }

    console.log(`[RAG-INDEX] Saved ${chunks.length} chunks for knowledgeId=${knowledgeId}.`);
}

/**
 * Replace the index of a saved knowledge item, and report a failure instead of hiding it
 * @returns {Promise<{indexed: boolean, warning?: string}>}
 */
async function refreshKnowledgeIndex(knowledgeItem, options = {}) {
    try {
        await deleteKnowledgeItemIndex(knowledgeItem.id);
        await indexKnowledgeItem(knowledgeItem, options);
        return { indexed: true };
    } catch (err) {
        console.error(`[RAG-INDEX] Indexing failed for knowledgeId=${knowledgeItem.id}:`, err);
        return {
            indexed: false,
            warning: 'Saved, but indexing failed, so the chatbot may miss this source. Open it and save it again to retry.'
        };
    }
}

async function hasKnowledgeIndex(knowledgeId) {
    const snapshot = await getFirestore().collection('knowledge_chunks').where('knowledgeId', '==', knowledgeId).limit(1).get();
    return !snapshot.empty;
}

/**
 * Delete index data for a given knowledge ID from Firestore and Pinecone
 * @param {string} knowledgeId
 */
async function deleteKnowledgeItemIndex(knowledgeId) {
    if (!knowledgeId) return;

    const firestore = getFirestore();

    // 1. Delete Firestore chunks
    const snapshot = await firestore
        .collection('knowledge_chunks')
        .where('knowledgeId', '==', knowledgeId)
        .get();

    if (!snapshot.empty) {
        // Small groups here too: removing large vectors counts toward the same write limit
        for (let start = 0; start < snapshot.docs.length; start += CHUNKS_PER_WRITE) {
            const batch = firestore.batch();
            snapshot.docs.slice(start, start + CHUNKS_PER_WRITE).forEach(doc => batch.delete(doc.ref));
            await batch.commit();
        }
        clearChunkCache();
        console.log(`[RAG-INDEX] Deleted ${snapshot.size} chunks from Firestore for knowledgeId=${knowledgeId}.`);
    }

    // 2. Delete from Pinecone
    if (isPineconeConfigured()) {
        try {
            await deletePineconeByKnowledgeId(knowledgeId);
        } catch (pineErr) {
            console.warn('[RAG-INDEX] Pinecone deletion error:', pineErr.message);
        }
    }
}

// ==================== Retrieval ====================

const STOPWORDS = new Set(('a an and are as at be but by can do does for from has have how i if in is it its me my of on or our please so tell that the their them there these they this to us was we what when where which who why will with you your about any some give know need want').split(' '));

const tokenize = (text) => (text || '').toLowerCase().match(/[a-z0-9]+/g) || [];

// Chunks per chatbot, cached briefly so every message doesn't re-read Firestore
const chunkCache = new Map();
const CHUNK_CACHE_MS = 60 * 1000;

function clearChunkCache(chatbotId) {
    if (chatbotId) chunkCache.delete(chatbotId);
    else chunkCache.clear();
}

async function loadKnowledge(chatbotId) {
    const cached = chunkCache.get(chatbotId);
    if (cached && Date.now() - cached.at < CHUNK_CACHE_MS) return cached;

    const firestore = getFirestore();
    const [snapshot, knowledgeSnap] = await Promise.all([
        firestore.collection('knowledge_chunks').where('chatbotId', '==', chatbotId).get(),
        firestore.collection('knowledge').where('chatbotId', '==', chatbotId).get()
    ]);

    // Titles (e.g. "ULA") often name the topic even when the body never repeats it
    const knowledge = new Map(knowledgeSnap.docs.map(doc => [doc.id, doc.data()]));
    const titleOf = (id) => {
        const k = knowledge.get(id);
        return k?.metadata?.title || k?.metadata?.fileName || k?.metadata?.url || '';
    };

    // Label each chunk with its source, so the AI can name the page and link to it
    const withSource = (id, text) => {
        const title = titleOf(id);
        const url = knowledge.get(id)?.metadata?.url;
        const lines = [];
        if (title) lines.push(`[${title}]`);
        if (/^https?:\/\//i.test(url || '')) lines.push(`Page link: ${url}`);
        return [...lines, text].join('\n');
    };

    const chunks = snapshot.docs
        .map(doc => doc.data())
        .filter(data => knowledge.has(data.knowledgeId)) // skip leftovers of deleted sources
        .map(data => {
            const vector = data.embeddings?.primary || Object.values(data.embeddings || {}).find(v => Array.isArray(v) && v.length) || [];
            const title = titleOf(data.knowledgeId);
            return {
                content: withSource(data.knowledgeId, data.content || ''),
                knowledgeId: data.knowledgeId,
                vector,
                tokens: new Set(tokenize(`${title} ${data.content}`))
            };
        });

    // Sources whose indexing failed still get keyword search over their raw text
    const indexed = new Set(chunks.map(c => c.knowledgeId));
    knowledge.forEach((k, id) => {
        if (indexed.has(id) || !k.content) return;
        const title = titleOf(id);
        chunkText(String(k.content), 1000, 200).forEach(part => chunks.push({
            content: withSource(id, part),
            knowledgeId: id,
            vector: [],
            tokens: new Set(tokenize(`${title} ${part}`))
        }));
    });

    // Links come from the full sources: older chunks may hold an address that was cut in half
    const links = new Map();
    knowledge.forEach(k => {
        for (const text of [k.metadata?.url, k.content]) {
            extractLinks(String(text || '')).forEach((link, key) => { if (!links.has(key)) links.set(key, link); });
        }
    });

    const loaded = { at: Date.now(), chunks, links };
    chunkCache.set(chatbotId, loaded);
    return loaded;
}

/**
 * Remove links the AI made up. Only addresses from the chatbot's knowledge, its instructions
 * or the visitor's own message may appear in an answer.
 * @param {string} answer
 * @param {object} options - { chatbotId, contextChunks, texts: other trusted text }
 */
async function removeInventedLinks(answer, { chatbotId = null, contextChunks = [], texts = [] } = {}) {
    if (!answer || !/https?:\/\/|www\./i.test(answer)) return answer;

    let known = null;
    if (chatbotId) {
        try {
            known = (await loadKnowledge(chatbotId)).links;
        } catch (err) {
            console.warn('[RAG-LINKS] Could not load known links, using this answer\'s context:', err.message);
        }
    }
    known = known || extractLinks(contextChunks.map(c => c.content).join('\n'));

    const trusted = new Map([...extractLinks(texts.filter(Boolean).join('\n')), ...known]);
    return verifyAnswerLinks(answer, trusted);
}

const usableKey = (key) => key && key.trim().length > 5 && !key.startsWith('your_') ? key.trim() : null;

/**
 * Embed the query in the SAME vector space the chunks were indexed in.
 * The space is identified by vector length: 3072 Gemini, 1024 Mistral, 1536 OpenAI, 768 hash fallback.
 * Uses the chatbot's own keys first (that's what indexing used), then environment keys.
 */
async function embedForDimension(text, dimension, chatbot = {}, apiKey = null) {
    try {
        if (dimension === 3072) {
            const key = usableKey(apiKey) || usableKey(chatbot.geminiApiKey) || usableKey(process.env.GEMINI_API_KEY);
            if (!key) return null;
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${key}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: { parts: [{ text }] } })
            });
            return res.ok ? (await res.json()).embedding?.values || null : null;
        }
        if (dimension === 1024) {
            const key = usableKey(apiKey) || usableKey(chatbot.mistralApiKey) || usableKey(process.env.MISTRAL_API_KEY);
            if (!key) return null;
            const res = await fetch('https://api.mistral.ai/v1/embeddings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
                body: JSON.stringify({ input: [text], model: 'mistral-embed' })
            });
            return res.ok ? (await res.json()).data?.[0]?.embedding || null : null;
        }
        if (dimension === 1536) {
            const key = usableKey(apiKey) || usableKey(chatbot.openaiApiKey) || usableKey(process.env.OPENAI_API_KEY);
            if (!key) return null;
            const res = await fetch('https://api.openai.com/v1/embeddings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
                body: JSON.stringify({ input: text, model: 'text-embedding-3-small' })
            });
            return res.ok ? (await res.json()).data?.[0]?.embedding || null : null;
        }
        if (dimension === 768) return generateDeterministicEmbedding(text, 768);
    } catch (err) {
        console.warn('[RAG-RETRIEVE] Query embedding failed:', err.message);
    }
    return null;
}

/**
 * Retrieve the most relevant knowledge chunks for a query.
 * Hybrid ranking: semantic similarity (same embedding space as the chunks) + IDF-weighted
 * keyword overlap, so exact terms like product names and acronyms ("ULA") still match.
 * @param {string} chatbotId
 * @param {string} query
 * @param {object} options - { chatbot, allowedKnowledgeIds, topK, apiKey }
 * @returns {Promise<Array<{content: string, score: number, knowledgeId: string}>>}
 */
async function retrieveContext(chatbotId, query, options = {}) {
    if (!query || !query.trim() || !chatbotId) return [];

    const { allowedKnowledgeIds = null, topK = 5, apiKey = null } = options;
    const chatbot = options.chatbot || {};

    let { chunks } = await loadKnowledge(chatbotId);
    if (allowedKnowledgeIds && allowedKnowledgeIds.length > 0) {
        chunks = chunks.filter(c => allowedKnowledgeIds.includes(c.knowledgeId));
    }
    if (chunks.length === 0) return [];

    // Embed the query in the space most chunks were indexed with
    const dimCounts = {};
    chunks.forEach(c => { if (c.vector.length) dimCounts[c.vector.length] = (dimCounts[c.vector.length] || 0) + 1; });
    const targetDim = Number(Object.entries(dimCounts).sort((a, b) => b[1] - a[1])[0]?.[0]) || 0;
    const queryVector = targetDim ? await embedForDimension(query, targetDim, chatbot, apiKey) : null;

    // IDF-weighted keyword overlap
    const queryTerms = [...new Set(tokenize(query).filter(t => !STOPWORDS.has(t)))];
    const idf = {};
    queryTerms.forEach(t => {
        const df = chunks.reduce((n, c) => n + (c.tokens.has(t) || c.tokens.has(t.replace(/s$/, '')) ? 1 : 0), 0);
        idf[t] = Math.log(1 + chunks.length / (1 + df));
    });
    const idfTotal = queryTerms.reduce((sum, t) => sum + idf[t], 0) || 1;

    const scored = chunks.map(c => {
        const keyword = queryTerms.reduce((sum, t) => sum + (c.tokens.has(t) || c.tokens.has(t.replace(/s$/, '')) ? idf[t] : 0), 0) / idfTotal;
        const semantic = queryVector && c.vector.length === queryVector.length ? Math.max(0, cosineSimilarity(queryVector, c.vector)) : null;
        const score = semantic === null ? keyword : 0.65 * semantic + 0.35 * keyword;
        return { content: c.content, knowledgeId: c.knowledgeId, score, semantic, keyword };
    });

    scored.sort((a, b) => b.score - a.score);

    // Drop clearly unrelated chunks so they don't confuse the model
    const results = scored
        .filter(r => r.keyword > 0 || (r.semantic !== null && r.semantic >= 0.45))
        .slice(0, topK)
        .map(({ content, score, knowledgeId }) => ({ content, score, knowledgeId }));

    console.log(`[RAG-RETRIEVE] ${results.length}/${chunks.length} chunks for chatbotId=${chatbotId} (vector ${queryVector ? targetDim + 'd' : 'unavailable'}).`);
    return results;
}

module.exports = {
    chunkText,
    getEmbedding,
    cosineSimilarity,
    indexKnowledgeItem,
    refreshKnowledgeIndex,
    hasKnowledgeIndex,
    deleteKnowledgeItemIndex,
    retrieveContext,
    removeInventedLinks,
    clearChunkCache
};
