import nodemailer from 'nodemailer';
import { getFirestore, admin } from './firebase-admin';
import { encryptSecret, decryptSecret } from './secrets';

/**
 * Organizations own chatbots and the mailbox all of their emails are sent from.
 * Firestore `organizations/{id}`:
 *   { ownerId, name, mail: { email, fromName, passwordEnc, verifiedAt } | null, createdAt, updatedAt }
 * The app password is only ever stored encrypted and never returned to the client.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function publicOrganization(org) {
    if (!org) return null;
    return {
        id: org.id,
        name: org.name,
        ownerId: org.ownerId,
        emailConfigured: !!org.mail?.passwordEnc,
        email: org.mail?.email || null,
        fromName: org.mail?.fromName || null,
        emailVerifiedAt: org.mail?.verifiedAt?.toDate?.().toISOString() || org.mail?.verifiedAt || null,
        createdAt: org.createdAt?.toDate?.().toISOString() || null
    };
}

export async function getOrganization(orgId) {
    if (!orgId) return null;
    const doc = await getFirestore().collection('organizations').doc(orgId).get();
    return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

export async function getOrganizationsByOwner(userId) {
    const snap = await getFirestore().collection('organizations').where('ownerId', '==', userId).get();
    return snap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
}

/** Returns the org if the user owns it, else null */
export async function getOwnedOrganization(orgId, userId) {
    const org = await getOrganization(orgId);
    return org && org.ownerId === userId ? org : null;
}

/**
 * Gmail SMTP login check. Throws a readable error when the address or app password is wrong.
 */
export async function verifyMailbox(email, appPassword) {
    if (!EMAIL_RE.test(email || '')) throw new Error('Enter a valid email address');
    const pass = String(appPassword || '').replace(/\s+/g, '');
    if (pass.length < 16) throw new Error('A Google App Password is 16 characters (spaces optional)');

    const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: email, pass } });
    try {
        await transporter.verify();
    } catch (err) {
        const msg = /Invalid login|Username and Password not accepted|535/i.test(err.message)
            ? 'Google rejected this email + App Password. Check both, and that 2-Step Verification is on for the account.'
            : `Could not connect to Gmail: ${err.message}`;
        throw new Error(msg);
    } finally {
        transporter.close();
    }
    return pass;
}

export async function createOrganization(userId, { name, email, appPassword, fromName }) {
    const cleanName = String(name || '').trim().slice(0, 80);
    if (!cleanName) throw Object.assign(new Error('Organization name is required'), { status: 400 });

    const pass = await verifyMailbox(email, appPassword).catch(err => { throw Object.assign(err, { status: 400 }); });

    const ref = getFirestore().collection('organizations').doc();
    const org = {
        ownerId: userId,
        name: cleanName,
        mail: {
            email: email.trim().toLowerCase(),
            fromName: String(fromName || cleanName).trim().slice(0, 80),
            passwordEnc: encryptSecret(pass),
            verifiedAt: admin.firestore.FieldValue.serverTimestamp()
        },
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    await ref.set(org);
    return getOrganization(ref.id);
}

export async function updateOrganization(orgId, { name, email, appPassword, fromName }) {
    const org = await getOrganization(orgId);
    if (!org) return null;

    const updates = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    if (typeof name === 'string' && name.trim()) updates.name = name.trim().slice(0, 80);

    const newEmail = typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;
    const emailChanged = newEmail && newEmail !== org.mail?.email;

    if (appPassword || emailChanged) {
        // Changing the address needs a password for it; re-verify before saving
        if (!appPassword) throw Object.assign(new Error('Enter the App Password for the new email address'), { status: 400 });
        const pass = await verifyMailbox(newEmail || org.mail?.email, appPassword).catch(err => { throw Object.assign(err, { status: 400 }); });
        updates.mail = {
            email: newEmail || org.mail.email,
            fromName: String(fromName ?? org.mail?.fromName ?? updates.name ?? org.name).trim().slice(0, 80),
            passwordEnc: encryptSecret(pass),
            verifiedAt: admin.firestore.FieldValue.serverTimestamp()
        };
        transporterCache.delete(orgId);
    } else if (typeof fromName === 'string' && org.mail) {
        updates['mail.fromName'] = fromName.trim().slice(0, 80);
    }

    await getFirestore().collection('organizations').doc(orgId).update(updates);
    return getOrganization(orgId);
}

/**
 * Existing accounts: bots created before organizations existed get a default
 * organization (email not configured yet) so nothing disappears.
 */
export async function ensureOrganizationsForUser(userId, chatbots) {
    const orgs = await getOrganizationsByOwner(userId);
    const orphans = chatbots.filter(b => !b.organizationId || !orgs.some(o => o.id === b.organizationId));
    if (orphans.length === 0) return orgs;

    let target = orgs[0];
    if (!target) {
        const ref = getFirestore().collection('organizations').doc();
        await ref.set({
            ownerId: userId,
            name: 'My Organization',
            mail: null,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        target = await getOrganization(ref.id);
        orgs.push(target);
    }

    const batch = getFirestore().batch();
    orphans.forEach(b => {
        batch.update(getFirestore().collection('chatbots').doc(b.id), { organizationId: target.id });
        b.organizationId = target.id;
    });
    await batch.commit();
    return orgs;
}

// ---------- Sending ----------

const transporterCache = new Map();

async function getOrgTransporter(org) {
    const cached = transporterCache.get(org.id);
    if (cached && cached.passwordEnc === org.mail.passwordEnc) return cached.transporter;

    const transporter = nodemailer.createTransport({
        service: 'gmail',
        pool: true,
        auth: { user: org.mail.email, pass: decryptSecret(org.mail.passwordEnc) }
    });
    transporterCache.set(org.id, { transporter, passwordEnc: org.mail.passwordEnc });
    return transporter;
}

/**
 * Send an email from the organization's own mailbox.
 * Returns null (and logs) when the organization has no mailbox configured: there is
 * deliberately no fallback to the platform address.
 */
export async function sendOrgEmail(orgOrId, to, subject, html, attachments) {
    const org = typeof orgOrId === 'string' ? await getOrganization(orgOrId) : orgOrId;
    const recipients = [...new Set((to || []).filter(Boolean))];
    if (!recipients.length) return null;

    if (!org?.mail?.passwordEnc) {
        console.warn(`[ORG-MAIL] Organization ${org?.id || orgOrId} has no email configured; skipping "${subject}".`);
        return null;
    }

    const transporter = await getOrgTransporter(org);
    const info = await transporter.sendMail({
        from: { name: org.mail.fromName || org.name, address: org.mail.email },
        to: recipients.join(', '),
        subject,
        html,
        ...(attachments ? { attachments } : {})
    });
    console.log(`[ORG-MAIL] Sent "${subject}" from ${org.mail.email}: ${info.messageId}`);
    return info;
}
