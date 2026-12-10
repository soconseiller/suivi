// Thème clair ou sombre, choisi dans le menu (clair, sombre ou comme le téléphone). Appliqué avant l'affichage.
(function () {
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function choix() { try { return localStorage.getItem('eh_theme') || 'clair'; } catch (e) { return 'clair'; } }
  function appliquer() {
    var t = choix();
    var sombre = t === 'sombre' || (t === 'auto' && mq && mq.matches);
    document.documentElement.setAttribute('data-theme', sombre ? 'sombre' : 'clair');
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.setAttribute('content', sombre ? '#15172B' : '#222468');
  }
  self.APPLI_THEME = {
    choix: choix,
    changer: function (t) { try { localStorage.setItem('eh_theme', t); } catch (e) { /* navigation privée */ } appliquer(); }
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', appliquer);
  appliquer();
  document.addEventListener('DOMContentLoaded', appliquer);
})();
