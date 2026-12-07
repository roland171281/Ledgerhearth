'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  hashPassword,
  verifyPassword,
  hashToken,
  generateApiToken,
  createSessionValue,
  verifySessionValue,
} = require('../server/auth');

test('hashPassword/verifyPassword: akzeptiert korrektes Passwort und lehnt falsches ab', () => {
  // Sicherheitskritisch: Passwort-Hashing muss verifizierbar sein, aber falsche Passwörter ablehnen.
  const hash = hashPassword('geheim123');
  assert.match(hash, /^scrypt:[a-f0-9]+:[a-f0-9]+$/);
  assert.equal(verifyPassword('geheim123', hash), true);
  assert.equal(verifyPassword('falsch', hash), false);
});

test('hashPassword: lehnt zu kurze Passwörter ab', () => {
  // Eingabevalidierung muss konsistent mit der API-Fehlermeldung sein.
  assert.throws(() => hashPassword('abc'), /mindestens 4 Zeichen/);
});

test('verifyPassword: ist robust gegen kaputte/fehlende Hashes', () => {
  // Darf bei korrupten Daten nicht werfen, sondern sicher "false" liefern.
  assert.equal(verifyPassword('x', null), false);
  assert.equal(verifyPassword('x', ''), false);
  assert.equal(verifyPassword('x', 'plain'), false);
  assert.equal(verifyPassword('x', 'scrypt:broken'), false);
  assert.equal(verifyPassword('x', 'scrypt:aa:zz'), false); // ungültiges Hex
});

test('hashToken/generateApiToken: Token ist zufällig, hashbar und stabil verifizierbar', () => {
  // API-Tokens werden nur gehasht gespeichert; der Rohwert muss eindeutig und vergleichbar sein.
  const t1 = generateApiToken();
  const t2 = generateApiToken();
  assert.match(t1, /^mtd_[A-Za-z0-9_-]+$/);
  assert.notEqual(t1, t2);
  assert.equal(hashToken(t1), hashToken(t1));
  assert.notEqual(hashToken(t1), hashToken(t2));
  assert.match(hashToken(t1), /^[a-f0-9]{64}$/);
});

test('createSessionValue/verifySessionValue: gültige Session wird akzeptiert', () => {
  // Session-Cookies müssen signiert und nach dem Signaturcheck wieder lesbar sein.
  const secret = 'test-secret';
  const value = createSessionValue('user-1', secret, 60);
  const verified = verifySessionValue(value, secret);
  assert.ok(verified);
  assert.equal(verified.uid, 'user-1');
  assert.ok(verified.exp > Math.floor(Date.now() / 1000));
});

test('createSessionValue/verifySessionValue: manipulierte oder fremde Signatur wird abgelehnt', () => {
  // Verhindert Session-Forgery durch geänderte Payload oder falsches Secret.
  const secret = 'test-secret';
  const value = createSessionValue('user-1', secret, 60);
  const [payload, sig] = value.split('.');
  const tamperedPayload = Buffer.from(JSON.stringify({ uid: 'admin', exp: Math.floor(Date.now() / 1000) + 9999 })).toString('base64url');
  assert.equal(verifySessionValue(`${tamperedPayload}.${sig}`, secret), null);
  assert.equal(verifySessionValue(value, 'other-secret'), null);
  assert.equal(verifySessionValue('kaputt', secret), null);
  assert.equal(verifySessionValue('', secret), null);
});

test('verifySessionValue: abgelaufene Session wird abgelehnt', () => {
  // Abgelaufene Sessions dürfen nicht mehr akzeptiert werden (Schutz nach Timeout).
  const secret = 'test-secret';
  const expired = createSessionValue('user-1', secret, -10);
  assert.equal(verifySessionValue(expired, secret), null);
});
