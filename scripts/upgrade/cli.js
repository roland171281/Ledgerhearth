'use strict';

/** Upgrade helper: check/backup/apply/rollback CLI dispatch. */

const shared = require('./shared');
const service = require('./service');
const backup = require('./backup');
const apply = require('./apply');
const { CONFIG, log, parseArgs, help, fs, path } = shared;
const { currentCommit, getVersionSafe } = service;
const { createBackup, exportBackup } = backup;
const { apply: applyUpgrade, rollback } = apply;

async function check(opts) {
  const version = await getVersionSafe();
  const backups = fs.existsSync(CONFIG.backupDir)
    ? fs.readdirSync(CONFIG.backupDir).filter((name) => fs.existsSync(path.join(CONFIG.backupDir, name, 'manifest.json')))
    : [];
  console.log(JSON.stringify({
    mode: opts.mode,
    root: CONFIG.root,
    commit: currentCommit(),
    version,
    backupDir: CONFIG.backupDir,
    backups: backups.sort().slice(-10),
  }, null, 2));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || opts.command === 'help') return help();
  if (opts.command === 'check') return check(opts);
  if (opts.command === 'backup') {
    if (opts.dryRun) return log('dry run: backup not created');
    const version = await getVersionSafe();
    const backup = await createBackup({ mode: opts.mode, version });
    if (opts.output) {
      const exported = await exportBackup(backup, opts.output);
      backup.manifest.exported = exported;
    }
    console.log(JSON.stringify(backup.manifest, null, 2));
    return;
  }
  if (opts.command === 'apply') return applyUpgrade(opts);
  if (opts.command === 'rollback') {
    return rollback({ mode: opts.mode, manifest: opts.backup, yes: opts.yes });
  }
}

module.exports = {
  check, main
};
