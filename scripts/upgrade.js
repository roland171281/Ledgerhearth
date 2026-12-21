'use strict';

/**
 * Host-side upgrade orchestrator entry point and compatibility facade.
 * Implementations live in ./upgrade/*.js.
 */

const shared = require('./upgrade/shared');
const service = require('./upgrade/service');
const backup = require('./upgrade/backup');
const apply = require('./upgrade/apply');
const cli = require('./upgrade/cli');

module.exports = {
  CONFIG: shared.CONFIG,
  parseArgs: shared.parseArgs,
  hashDir: shared.hashDir,
  verifyDirCopy: shared.verifyDirCopy,
  verifySqlDump: backup.verifySqlDump,
  verifyBackup: backup.verifyBackup,
  exportBackup: backup.exportBackup,
  makeBackupDir: backup.makeBackupDir,
  findServerPids: service.findServerPids,
  composeArgs: service.composeArgs,
  audit: apply.audit,
  acquireLock: apply.acquireLock,
  backupLocal: backup.backupLocal,
  restoreLocal: backup.restoreLocal,
};

if (require.main === module) {
  cli.main().catch((err) => {
    console.error(`[upgrade] ERROR: ${err.message}`);
    process.exit(1);
  });
}
