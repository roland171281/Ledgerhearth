'use strict';

/** Global administrator access decisions in the shared policy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectAccess } = require('../server/services/project-access');
const { createAdminRoutes } = require('../server/routes/admin-routes');

test('admin routes require the shared authorization policy', () => {
  assert.throws(() => createAdminRoutes({}), TypeError);
});

test('shared policy grants admin access only to cookie-authenticated administrators', async () => {
  const policy = createProjectAccess({});
  const decide = (authType, actorRole) => policy.authorize(null, {
    userId: 'actor', action: 'system.admin.access',
    resource: { type: 'system', id: 'admin' }, authType, actorRole,
  });
  assert.equal(await decide('cookie', 'admin'), true);
  assert.equal(await decide('cookie', 'member'), false);
  assert.equal(await decide('token', 'admin'), false);
  assert.equal(await policy.authorize(null, { action: 'system.admin.access', resource: { type: 'system', id: 'admin' } }), false);
  await assert.rejects(() => policy.authorize(null, {
    userId: 'actor', action: 'system.user.delete', resource: { type: 'system', id: 'admin' },
  }), TypeError);
});
