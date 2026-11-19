import { getRealtimeDb } from './firebase-admin';
import { getOrganization, sendOrgEmail } from './organizations';

/**
 * Who gets notification emails for a chatbot: the organization's own mailbox,
 * plus any extra addresses configured on the chatbot.
 */
export async function getNotificationRecipients(chatbot) {
    const org = await getOrganization(chatbot?.organizationId);
    return [...new Set([
        org?.mail?.email,
        ...(chatbot?.notificationEmails || [])
    ].filter(Boolean).map(e => e.toLowerCase()))];
}

/**
 * Send an email on behalf of a chatbot, from its organization's mailbox.
 * Skips silently (logged) when the organization has no mailbox configured.
 */
export async function sendChatbotEmail(chatbot, to, subject, html, attachments) {
    if (!chatbot?.organizationId) {
        console.warn(`[ORG-MAIL] Chatbot ${chatbot?.id} has no organization; skipping "${subject}".`);
        return null;
    }
    return sendOrgEmail(chatbot.organizationId, to, subject, html, attachments);
}

/**
 * True when the owner has the dashboard open (heartbeat within the last 60s).
 */
export async function isOwnerOnDashboard(userId) {
    if (!userId) return false;
    try {
        const snap = await getRealtimeDb().ref(`presence/${userId}`).once('value');
        const status = snap.val();
        if (!status) return false;
        return status.online === true && Date.now() - (status.lastSeen || 0) < 60 * 1000;
    } catch (err) {
        console.warn('[PRESENCE-CHECK] Error checking dashboard presence:', err.message);
        return false;
    }
}

export function appUrl(path = '') {
    return `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}${path}`;
}

export function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
