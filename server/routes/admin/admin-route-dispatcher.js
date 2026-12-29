'use strict';

/**
 * Dispatches authenticated admin requests to user and system handlers.
 */

function installAdminRouteDispatcher(__ctx) {
  async function handle(args) {
    if (!args.pathname.startsWith('/api/admin/')) return false;
    await __ctx.assertAdmin(args.session, args.userId);
    if (await __ctx.handleUserRoutes(args)) return true;
    return __ctx.handleSystemRoutes(args);
  }

  return { handle };
}

module.exports = { installAdminRouteDispatcher };
