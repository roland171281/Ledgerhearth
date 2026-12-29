'use strict';

/** Factory module createAccountUI; decomposed implementation lives in ./account. */

import { api } from '../core/api.js';
import { $, tr, i18n, fmtTime } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { createAdminUsersUI, askPassword } from './admin-users.js';
import { THEMES } from '../core/themes.js';
import { FONT_SIZES } from '../core/font-size.js';
import { installAccountBar } from './account/account-bar.js';
import { installAccountAuthGates } from './account/account-auth-gates.js';
import { installAccountFn02 } from './account/account-fn-02.js';
import { installAccountFn03 } from './account/account-fn-03.js';
import { runAccountInit01 } from './account/account-init-01.js';

/** Factory createAccountUI (decomposed into ./account). */
export function createAccountUI({
  getUser, setUser, render, applyUserPreferences, applyTheme, setFontSize, effectiveAccent, setAccent,
  loadAllData, flushMutations, setOverlay, resetData, openShortcutHelp,
}) {
  const __ctx = {
    getUser,
    setUser,
    render,
    applyUserPreferences,
    applyTheme,
    setFontSize,
    effectiveAccent,
    setAccent,
    loadAllData,
    flushMutations,
    setOverlay,
    resetData,
    openShortcutHelp,
    api,
    $,
    tr,
    i18n,
    fmtTime,
    iconSvg,
    createAdminUsersUI,
    askPassword,
    THEMES,
    FONT_SIZES,
  };
  for (const install of [installAccountBar, installAccountAuthGates, installAccountFn02, installAccountFn03]) Object.assign(__ctx, install(__ctx));
  runAccountInit01(__ctx);


  return { renderAccountBar: __ctx.renderAccountBar, showAuthGate: __ctx.showAuthGate, showPasswordChangeGate: __ctx.showPasswordChangeGate, openAccountModal: __ctx.openAccountModal };
}
