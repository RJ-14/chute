// GA4, Tag Manager and Matomo, plus one function for events. What visitors type into the bar is never sent.
(function () {
  var cfg = window.CHUTE_ANALYTICS || {};
  var add = function (src) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  };
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
  window.trackChuteEvent = function () {};
  // Only the real site counts, not a preview on someone's computer.
  if (location.hostname !== 'chute.omnisyncfi.nl') return;

  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  window.gtag('js', new Date());
  window.gtag('config', cfg.ga4MeasurementId);
  add('https://www.googletagmanager.com/gtag/js?id=' + cfg.ga4MeasurementId);
  add('https://www.googletagmanager.com/gtm.js?id=' + cfg.gtmContainerId);

  if (cfg.matomoUrl && cfg.matomoSiteId) {
    var u = cfg.matomoUrl.replace(/\/+$/, '') + '/';
    var paq = (window._paq = window._paq || []);
    paq.push(['trackPageView'], ['enableLinkTracking'], ['setTrackerUrl', u + 'matomo.php'], ['setSiteId', String(cfg.matomoSiteId)]);
    add(u + 'matomo.js');
  }

  window.trackChuteEvent = function (category, action, label) {
    window.gtag('event', action, { event_category: category, event_label: label });
    window.dataLayer.push({ event: action, event_category: category, event_label: label });
    if (window._paq) window._paq.push(['trackEvent', category, action, label]);
  };
})();
