/**
 * Link rules shared by every AI provider prompt
 */
const LINK_INSTRUCTION = `LINKS: When a page would help the visitor, include 1-2 relevant links in your answer as markdown, for example [Page name](https://...). Use only addresses that appear in the Knowledge Base Context (including "Page link" lines) or in the instructions above, and copy them exactly. Never invent, guess or change an address. If no relevant address is available, answer without a link.`;

module.exports = { LINK_INSTRUCTION };
