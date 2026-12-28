/** Issue opaque, actor-bound tokens for preserving redacted document links on unchanged saves. */
'use strict';

const crypto = require('node:crypto');

const TOKEN_TTL_MS = 10 * 60 * 1000;

/** Creates opaque, actor/resource-bound preservation tokens for redacted documents. */
function createDocumentPreservation(secret, now = Date.now) {
  if (!secret) throw new TypeError('Document preservation requires a shared secret.');
  const key = crypto.createHash('sha256').update(String(secret)).digest();

  function issue(userId, resource, original, projected) {
    if (original === projected) return null;
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
    const payload = JSON.stringify({ userId, resource, original, projected, expiresAt: now() + TOKEN_TTL_MS });
    const ciphertext = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
    return [nonce, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.');
  }

  function restore(userId, resource, submitted, token) {
    if (typeof token !== 'string' || !token) return submitted;
    try {
      const [nonce, tag, ciphertext, extra] = token.split('.');
      if (!nonce || !tag || !ciphertext || extra !== undefined) return submitted;
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]);
      const payload = JSON.parse(plaintext.toString('utf8'));
      if (payload.userId !== userId || payload.resource !== resource || payload.projected !== submitted || payload.expiresAt < now()) return submitted;
      return payload.original;
    } catch {
      return submitted;
    }
  }

  return { issue, restore };
}

module.exports = { createDocumentPreservation };
