/* Тема до первой отрисовки: без вспышки светлого фона в тёмном режиме. */
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('arpi.prefs.v1') || '{}');
    var mode = p.theme || 'auto';
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = mode === 'dark' || (mode === 'auto' && dark) ? 'dark' : 'light';
    document.documentElement.dataset.palette = p.palette || 'auto';
    document.documentElement.dataset.iconShape = p.iconShape || 'squircle';
    var wall = p.wallpaper || 'forest';
    if (document.body) document.body.dataset.wallpaper = wall;
    else document.addEventListener('DOMContentLoaded', function () { document.body.dataset.wallpaper = wall; });
    document.documentElement.style.setProperty('--icon-radius', Math.min(50, Math.max(4, Number(p.iconRadius) || 28)) + 'px');
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.dataset.palette = 'auto';
    document.documentElement.dataset.iconShape = 'squircle';
  }
})();
