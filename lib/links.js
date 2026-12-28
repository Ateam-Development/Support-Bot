/**
 * Find links in plain chat text so they can be rendered as clickable anchors.
 */

const BARE_LINK = /(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi;
// Groups: label and address of a markdown link. Bare addresses match without groups.
const MARKDOWN_OR_BARE_LINK = /\[([^\]\n]{1,300})\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)|(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi;

// Punctuation that ends a sentence is not part of the address
function trimAddress(address) {
    let end = address.length;
    // Closing brackets without an opening one belong to the sentence: "(see https://a.com)"
    let unmatched = address.split(')').length - address.split('(').length;
    while (end > 0) {
        const last = address[end - 1];
        if (/[.,!?;:'*\]]/.test(last)) {
            end--;
        } else if (last === ')' && unmatched > 0) {
            unmatched--;
            end--;
        } else {
            break;
        }
    }
    return address.slice(0, end);
}

/**
 * Split text into plain and link parts. Joining plain text and labels keeps the message intact.
 * @param {string} text
 * @param {object} options - markdown: also turn [label](https://...) into a link. Leave it off for
 *   visitor messages, so a label can never hide where the link really goes.
 * @returns {Array<{text: string, href?: string}>}
 */
function splitLinks(text, { markdown = false } = {}) {
    const source = String(text ?? '');
    const parts = [];
    let plain = '';

    const addLink = (label, href) => {
        if (plain) parts.push({ text: plain });
        plain = '';
        parts.push({ text: label, href });
    };

    let position = 0;
    for (const match of source.matchAll(markdown ? MARKDOWN_OR_BARE_LINK : BARE_LINK)) {
        plain += source.slice(position, match.index);
        position = match.index + match[0].length;

        if (match[1]) {
            addLink(match[1], match[2]);
            continue;
        }

        const address = trimAddress(match[0]);
        const href = /^www\./i.test(address) ? `https://${address}` : address;
        if (URL.canParse(href)) {
            addLink(address, href);
            plain = match[0].slice(address.length);
        } else {
            plain += match[0];
        }
    }

    plain += source.slice(position);
    if (plain) parts.push({ text: plain });
    return parts;
}

module.exports = { splitLinks };
