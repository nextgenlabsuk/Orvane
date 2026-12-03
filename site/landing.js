/* DAYMATE landing page: menu, install tabs, gentle reveal. No libraries, no tracking, no cookies. */
(function () {
  'use strict';
  var d = document;
  d.documentElement.classList.add('js');

  // mobile menu
  var btn = d.getElementById('navMenu'), links = d.getElementById('navLinks');
  if (btn && links) {
    var close = function () { links.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', function () { var open = links.classList.toggle('is-open'); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); });
    links.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  }

  // install tabs (start on the visitor's own device)
  var tabs = Array.prototype.slice.call(d.querySelectorAll('[role=tab]'));
  function show(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab; t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1;
      d.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(t); });
    t.addEventListener('keydown', function (e) {
      var n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1; if (n < 0) return;
      e.preventDefault(); show(tabs[(n + tabs.length) % tabs.length], true);
    });
  });
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var mine = isIOS ? 'tab-ios' : /Android/.test(ua) ? 'tab-android' : /Windows|Macintosh|Linux|CrOS/.test(ua) ? 'tab-desktop' : 'tab-ios';
  var first = d.getElementById(mine); if (first) show(first);

  // reveal on scroll
  var items = d.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { items.forEach(function (el) { el.classList.add('is-in'); }); }
  else {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }

  var y = d.getElementById('year'); if (y) y.textContent = new Date().getFullYear();
})();
