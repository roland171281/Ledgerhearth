'use strict';

// Facade: keeps the historical require('./auth') surface for routes, repositories and tests.
module.exports = {
  ...require('./auth/password'),
  ...require('./auth/session'),
  ...require('./auth/middleware'),
};
