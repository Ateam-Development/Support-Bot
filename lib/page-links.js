/**
 * Keep links intact while scraped pages and files are cleaned up by AI and split into chunks
 */

// [label](address "title"), including image labels such as [![alt](picture)](address). Skips plain images.
const MARKDOWN_LINK = /(?<!!)\[((?:!\[[^\[\]]*\]\([^()\n]{0,2000}\)|[^\[\]])*)\]\(\s*<?([^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+"[^"]*")?\s*\)/g;
const BARE_LINK = /(?:https?:\/\/|\bwww\.)[^\s<>"()\[\]]+(?:\([^\s()]*\)[^\s<>"()\[\]]*)*/gi;
const VAGUE_LABEL = /^(read|learn|find out|see|view|know|show)? ?(more|details|here|now|all)$|^(click|tap) here$|^(link|here)$/i;

// Two spellings of one address compare as equal
const linkKey = (href) => href.replace(/^https?:\/\//i, '').replace(/#.*$/, '').replace(/\/$/, '');

function cleanLabel(label) {
    return label
        .replace(/!\[([^\[\]]*)\]\([^()\n]{0,2000}\)/g, '$1')
        .replace(/[\\*_`#]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100);
}

// "Read more" says nothing about the page, so add words from its address
function describeLink(label, href) {
    if (label && !VAGUE_LABEL.test(label)) return label;
    const { hostname, pathname } = new URL(href);
    let slug = pathname.split('/').filter(Boolean).pop() || '';
    try { slug = decodeURIComponent(slug); } catch { /* keep the raw slug */ }
    const words = slug.replace(/\.\w+$/, '').replace(/[-_+\[\]]+/g, ' ').trim() || hostname;
    return label ? `${label}: ${words}` : words;
}

/**
 * Turn relative links such as /contact into full addresses
 */
function resolveLinks(markdown, baseUrl) {
    if (!baseUrl) return markdown;
    return markdown.replace(MARKDOWN_LINK, (whole, label, address) => {
        if (address.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(address) || !URL.canParse(address, baseUrl)) return whole;
        return `[${label}](${new URL(address, baseUrl).href})`;
    });
}

/**
 * List the web links in a text, once each
 * @returns {Map<string, {label: string, href: string}>}
 */
function extractLinks(text) {
    const found = new Map();
    const add = (label, address) => {
        const href = /^www\./i.test(address) ? `https://${address}` : address;
        if (!/^https?:\/\//i.test(href) || !URL.canParse(href)) return;
        const key = linkKey(href);
        const known = found.get(key);
        if (!known || (VAGUE_LABEL.test(known.label) && label)) found.set(key, { label, href });
    };

    const rest = text.replace(MARKDOWN_LINK, (whole, label, address) => {
        add(cleanLabel(label), address);
        return ' ';
    }).replace(/!\[[^\[\]]*\]\([^()\n]{0,2000}\)/g, ' ');
    for (const [address] of rest.matchAll(BARE_LINK)) add('', address.replace(/[.,!?;:'*]+$/, ''));
    return found;
}

/**
 * Compare AI-cleaned text with its source: put back links the AI dropped, and
 * turn links the AI made up into plain text.
 */
function restoreLinks(source, cleaned) {
    const original = extractLinks(source);

    const checked = cleaned
        .replace(/\[([^\[\]\n]*)\]\([^()\s]{0,2000}$/, '$1') // answer was cut off inside a link
        .replace(MARKDOWN_LINK, (whole, label, address) =>
            /^https?:\/\//i.test(address) && !original.has(linkKey(address)) ? label : whole);

    const kept = extractLinks(checked);
    const missing = [...original].filter(([key]) => !kept.has(key)).map(([, link]) => link);
    if (missing.length === 0) return checked;

    const list = missing.map(({ label, href }) => `- [${describeLink(label, href)}](${href})`).join('\n');
    return `${checked.trimEnd()}\n\n## Links on this page\n${list}`;
}

/**
 * Build a function that moves a cut position out of a link, back to where the link starts
 */
function linkSnapper(text) {
    const spans = [MARKDOWN_LINK, BARE_LINK].flatMap(pattern =>
        [...text.matchAll(pattern)].map(m => [m.index, m.index + m[0].length]));
    return (position) => spans.reduce(
        (start, [from, to]) => (from < position && position < to ? Math.min(start, from) : start), position);
}

module.exports = { resolveLinks, extractLinks, restoreLinks, linkSnapper };
