'use strict';

/** Installs appearance, accent, and font controls. */
export function installSettingsAppearanceControls(__ctx, __lc) {
      __lc.themeCards = [...__lc.bd.querySelectorAll('.theme-card')];


      __lc.markTheme = (id) => {
        for (const card of __lc.themeCards) {
          const active = card.dataset.themeId === id;
          card.classList.toggle('active', active);
          card.setAttribute('aria-pressed', String(active));
        }
      };


      for (const card of __lc.themeCards) {
        card.onclick = () => {
          __ctx.applyTheme(card.dataset.themeId);
          __lc.markTheme(card.dataset.themeId);
          const accent = __lc.bd.querySelector('#acc-accent');
          if (accent && !localStorage.getItem('accent')) {
            requestAnimationFrame(() => { accent.value = __ctx.effectiveAccent(); });
          }
        };
      }


      __lc.accentInput = __lc.bd.querySelector('#acc-accent');


      __lc.accentInput.addEventListener('input', () => __ctx.setAccent(__lc.accentInput.value));


      __lc.accentInput.addEventListener('change', () => __ctx.setAccent(__lc.accentInput.value));


      __lc.bd.querySelector('#acc-accent-reset').onclick = () => {
        __ctx.setAccent('');
        requestAnimationFrame(() => { __lc.accentInput.value = __ctx.effectiveAccent(); });
      };


      __lc.fontButtons = [...__lc.bd.querySelectorAll('[data-font-size]')];


      __lc.markFontSize = (id) => {
        for (const button of __lc.fontButtons) button.setAttribute('aria-pressed', String(button.dataset.fontSize === id));
      };


      for (const button of __lc.fontButtons) {
        button.onclick = () => {
          __ctx.setFontSize(button.dataset.fontSize);
          __lc.markFontSize(button.dataset.fontSize);
        };
      }



}
