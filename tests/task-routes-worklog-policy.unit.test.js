'use strict';

/** Route-level checks for the task work-log capability preflight. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { createTaskRoutes } = require('../server/routes/task-routes');

test('work-log routes conceal a visible task without worklog capability before mutation', async () => {
  let mutations = 0;
  const routes = createTaskRoutes({ store: {
    async getTaskById() { return { id: 'task-1', capabilities: { worklog: false } }; },
    async setWorkLog() { mutations++; }, async deleteWorkLog() { mutations++; },
  } });
  for (const method of ['PUT', 'DELETE']) {
    const response = makeResponse();
    const handled = await routes.handle({
      req: Readable.from([JSON.stringify({ hours: 2 })]), res: response, method,
      pathname: '/api/tasks/task-1/work/2026-12-27', userId: 'reader', notify() { mutations++; },
    });
    assert.equal(handled, true);
    assert.equal(response.status, 404);
    assert.equal(JSON.parse(response.body).code, 'NOT_FOUND');
  }
  assert.equal(mutations, 0);
});

function makeResponse() {
  return {
    writeHead(status) { this.status = status; },
    end(body) { this.body = body; },
  };
}
