import React from 'react';
import { splitLinks } from '@/lib/links';

// Plain message text with clickable links that open in a new tab
export default function LinkedText({ text, markdown = false }) {
    return splitLinks(text, { markdown }).map((part, i) => part.href ? (
        <a
            key={i}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: 'underline', overflowWrap: 'anywhere' }}
        >
            {part.text}
        </a>
    ) : (
        <React.Fragment key={i}>{part.text}</React.Fragment>
    ));
}
