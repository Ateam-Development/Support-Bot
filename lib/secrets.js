import crypto from 'crypto';

/**
 * AES-256-GCM encryption for secrets stored in Firestore (e.g. Gmail app passwords).
 * Key: EMAIL_ENCRYPTION_KEY (any string, hashed to 32 bytes). Falls back to a key derived
 * from the Firebase Admin private key so encryption works without extra setup.
 */
function getKey() {
    const source = process.env.EMAIL_ENCRYPTION_KEY || process.env.FIREBASE_PRIVATE_KEY;
    if (!source) throw new Error('No encryption key available (set EMAIL_ENCRYPTION_KEY)');
    return crypto.createHash('sha256').update(`org-mail:${source}`).digest();
}

export function encryptSecret(plain) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
    const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload) {
    const [version, iv, tag, data] = String(payload || '').split(':');
    if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unsupported secret format');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
