'use strict';

/**
 * Per-user locale and display preference updates.
 */

function installUserPreferences(__ctx) {
    /** Updates supported per-user preferences (locale/theme/accent/font size). */
    async function updateUserPreferences(userId, patch = {}) {
      const sets = [];
      const vals = [];
      const addSet = (col, value) => {
        vals.push(value);
        sets.push(`${col} = $${vals.length}`);
      };
  
      if (patch.locale !== undefined) {
        const locale = String(patch.locale || '').trim().toLowerCase();
        if (!__ctx.SUPPORTED_LOCALES.has(locale)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unsupported locale: ' + patch.locale);
        }
        addSet('locale', locale);
      }
  
      if (patch.theme !== undefined) {
        const theme = String(patch.theme || '').trim().toLowerCase();
        if (!__ctx.SUPPORTED_THEMES.has(theme)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unsupported theme: ' + patch.theme);
        }
        addSet('theme', theme);
      }
  
      if (patch.accent !== undefined) {
        const accent = String(patch.accent || '').trim();
        if (accent && !__ctx.HEX_COLOR_RE.test(accent)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Invalid accent color: ' + patch.accent);
        }
        addSet('accent', accent.toLowerCase());
      }
  
      if (patch.font_size !== undefined) {
        const fontSize = String(patch.font_size || '').trim().toLowerCase();
        if (!__ctx.SUPPORTED_FONT_SIZES.has(fontSize)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unsupported font size: ' + patch.font_size);
        }
        addSet('font_size', fontSize);
      }
  
      if (sets.length) {
        vals.push(userId);
        const r = await __ctx.db.query(
          `UPDATE users SET ${sets.join(', ')} WHERE id = $${vals.length}`,
          vals
        );
        if (!r.rowCount) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      }
  
      return __ctx.getUserById(userId);
    }

  return { updateUserPreferences };
}

module.exports = { installUserPreferences };
