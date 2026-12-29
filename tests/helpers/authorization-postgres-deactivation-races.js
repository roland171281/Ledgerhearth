'use strict';

/** Run the bundled project/task account-deactivation race matrix. */
const taskRaces = require('./authorization-postgres-deactivation-task-races');
const projectRaces = require('./authorization-postgres-deactivation-project-races');

async function assertProtectedMutationDeactivationOrders(input) {
  await taskRaces.runTaskDeactivationRaces(input);
  await projectRaces.runProjectDeactivationRaces(input);
}

module.exports = { assertProtectedMutationDeactivationOrders };
