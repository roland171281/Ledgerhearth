'use strict';

/** Direct PostgreSQL operator entry point for one-time owner remediation. */
const { createDatabase } = require('../server/db');
const { createProjectOwnerRemediation } = require('./project-owner-remediation');

/**
 * Runs a read-only check or one explicit owner assignment.
 * @param {string[]} argv Command arguments.
 * @param {NodeJS.ProcessEnv} env Process environment.
 * @param {{log: Function, error: Function}} output Output callbacks.
 * @returns {Promise<number>} Process exit code.
 * @throws {Error} When database access or persistence fails.
 */
async function main(argv = process.argv.slice(2), env = process.env, output = console) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL muss für die Owner-Reparatur gesetzt sein');
  const command = parseCommand(argv);
  const db = createDatabase({ databaseUrl: env.DATABASE_URL });
  try {
    const remediation = createProjectOwnerRemediation({ db });
    if (command.type === 'check') return await printCheck(remediation, output);
    const result = await remediation.assignProjectOwner(command);
    output.log(`Aktiver Owner ${result.userId} für Projekt ${result.projectId} gesetzt; Audit ${result.auditId}.`);
    return 0;
  } finally {
    await db.close();
  }
}

/**
 * Parses the deliberately small operator command surface.
 * @param {string[]} argv Command arguments.
 * @returns {{type: string, projectId?: string, userId?: string, operator?: string, changeReference?: string}} Validated command shape.
 * @throws {Error} When the invocation is not an explicit check or assignment.
 */
function parseCommand(argv) {
  if (argv.length === 1 && argv[0] === '--check') return { type: 'check' };
  if (argv.length === 7 && argv[0] === '--assign' && argv[3] === '--operator' && argv[5] === '--change-reference') {
    return { type: 'assign', projectId: argv[1], userId: argv[2], operator: argv[4], changeReference: argv[6] };
  }
  throw new Error('Verwendung: --check oder --assign <projectId> <userId> --operator <name> --change-reference <ticket>');
}

/**
 * Prints the read-only owner check and returns its release-gate exit code.
 * @param {{listProjectsWithoutActiveOwner: Function}} remediation Read-only remediation query.
 * @param {{log: Function, error: Function}} output Output callbacks.
 * @returns {Promise<number>} Zero when no remediation is required, otherwise one.
 * @throws {Error} When the database query fails.
 */
async function printCheck(remediation, output) {
  const projects = await remediation.listProjectsWithoutActiveOwner();
  if (projects.length === 0) {
    output.log('Alle Projekte haben einen aktiven Owner.');
    return 0;
  }
  for (const project of projects) output.log(`${project.id}\t${project.status}\t${project.name}`);
  output.error(`${projects.length} Projekt(e) benötigen vor dem Release einen aktiven Owner.`);
  return 1;
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(`Owner-Reparatur fehlgeschlagen: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { main, parseCommand, printCheck };
