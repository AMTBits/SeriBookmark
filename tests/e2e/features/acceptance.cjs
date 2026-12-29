const { runGroups } = require('../runner.cjs');

runGroups({
  routes: require('./routes.cjs'),
  landing: require('./landing.cjs'),
  welcome: require('./welcome.cjs'),
  'start-page': require('./start-page.cjs'),
  navigation: require('./navigation.cjs'),
  drafts: require('./drafts.cjs'),
  services: require('./services.cjs'),
  wikipedia: require('./wikipedia.cjs'),
  platforms: require('./platforms.cjs'),
  notifications: require('./notifications.cjs'),
  saving: require('./saving.cjs'),
}).catch(error => { console.error(error); process.exitCode = 1; });
