// Keep the backup shortcut in sync with the integrity suite.
const { main } = require('../integrity/acceptance.cjs');

main(['--imports', '--restores', '--legacy', '--backup-ui'])
  .catch(error => { console.error(error); process.exitCode = 1; });
