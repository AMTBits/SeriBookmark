const { runGroups } = require('../runner.cjs');

runGroups({
  backups: require('./backups.cjs'),
  lists: require('./lists.cjs'),
  progress: require('./progress.cjs'),
  saving: require('../features/saving.cjs'),
  reflow: require('./reflow.cjs'),
  semantics: require('./semantics.cjs'),
  dialogs: require('./dialogs.cjs'),
  appearance: require('./appearance.cjs'),
}).catch(error => { console.error(error); process.exitCode = 1; });
