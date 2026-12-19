// Client-side page switching for the makerspace pages.
//
// A normal link click makes the browser load a whole new page, which shows
// its loading spinner in the tab and restarts everything. Instead, same-site
// links are fetched in the background and only <main> is swapped (inside a
// view transition when supported). The top bar and footer stay in place.
// makerspace.js listens for "makerspace:page-swapped" to wire up the new page.
// Anything unexpected falls back to a normal navigation.
(function () {
  const MAIN_SELECTOR = '#main';
  const NAV_LINK_SELECTOR = '#makerspaceNav a[href]';

  const pageCache = new Map();

  function basePath() {
    return (window.MAKERSPACE_BASE || '').replace(/\/$/, '');
  }

  function routableUrl(anchor, event) {
    if (event.defaultPrevented || event.button !== 0) return null;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
    if (anchor.target && anchor.target !== '_self') return null;
    if (anchor.hasAttribute('download') || anchor.dataset.noRouter !== undefined) return null;
    const url = new URL(anchor.href, location.href);
    if (url.origin !== location.origin) return null;
    if (!url.pathname.startsWith(basePath() + '/')) return null;
    // Same page, only the #hash changed: let the browser scroll.
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return null;
    return url;
  }

  function fetchPage(href) {
    if (!pageCache.has(href)) {
      const request = fetch(href, { credentials: 'same-origin' }).then(function (response) {
        const type = response.headers.get('content-type') || '';
        if (!response.ok || !type.includes('text/html')) {
          throw new Error(`Page fetch failed (${response.status}) for ${href}`);
        }
        return response.text().then((html) => ({ html, finalUrl: response.url || href }));
      });
      pageCache.set(href, request);
      // Keep a prefetched page briefly, then refetch so content stays fresh.
      request.then(
        () => setTimeout(() => pageCache.delete(href), 30000),
        () => pageCache.delete(href)
      );
    }
    return pageCache.get(href);
  }

  function syncNavActiveState(newDoc) {
    const fresh = new Map();
    newDoc.querySelectorAll(NAV_LINK_SELECTOR).forEach((link) => {
      fresh.set(link.getAttribute('href'), link);
    });
    document.querySelectorAll(NAV_LINK_SELECTOR).forEach((link) => {
      const match = fresh.get(link.getAttribute('href'));
      const active = !!(match && match.classList.contains('is-active'));
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function swapIn(newDoc, url) {
    const currentMain = document.querySelector(MAIN_SELECTOR);
    const newMain = newDoc.querySelector(MAIN_SELECTOR);
    if (!currentMain || !newMain) throw new Error('Page is missing #main; cannot swap.');
    currentMain.replaceWith(document.importNode(newMain, true));
    document.title = newDoc.title;
    syncNavActiveState(newDoc);
    if (url.hash) {
      const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (target) target.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
  }

  async function navigate(href, options) {
    const opts = options || {};
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) {
      location.href = url.href;
      return;
    }
    let page;
    try {
      page = await fetchPage(url.href);
    } catch (error) {
      console.warn('Router fetch failed; doing a normal page load.', error);
      location.href = url.href;
      return;
    }
    const finalUrl = new URL(page.finalUrl, location.href);
    finalUrl.hash = url.hash;
    const newDoc = new DOMParser().parseFromString(page.html, 'text/html');

    const update = function () {
      swapIn(newDoc, finalUrl);
      if (!opts.fromHistory) history.pushState({ makerspace: true }, '', finalUrl.href);
      window.dispatchEvent(new CustomEvent('makerspace:page-swapped', { detail: { url: finalUrl.href } }));
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      if (document.startViewTransition && !reducedMotion) {
        await document.startViewTransition(update).updateCallbackDone;
      } else {
        update();
      }
    } catch (error) {
      console.warn('Page swap failed; doing a normal page load.', error);
      location.href = finalUrl.href;
      return;
    }
    const main = document.querySelector(MAIN_SELECTOR);
    if (main) {
      main.setAttribute('tabindex', '-1');
      main.focus({ preventScroll: true });
    }
  }

  document.addEventListener('click', function (event) {
    const anchor = event.target.closest && event.target.closest('a[href]');
    if (!anchor) return;
    const url = routableUrl(anchor, event);
    if (!url) return;
    event.preventDefault();
    navigate(url.href);
  });

  // Start fetching when a link is hovered or touched, so the click is instant.
  function prefetchFromEvent(event) {
    const anchor = event.target.closest && event.target.closest('a[href]');
    if (!anchor) return;
    const url = routableUrl(anchor, { button: 0 });
    if (url) fetchPage(url.href).catch(() => {});
  }
  document.addEventListener('pointerover', prefetchFromEvent, { passive: true });
  document.addEventListener('touchstart', prefetchFromEvent, { passive: true });

  window.addEventListener('popstate', function () {
    navigate(location.href, { fromHistory: true });
  });

  // Back/forward needs an entry for the first page too.
  history.replaceState({ makerspace: true }, '', location.href);

  window.MakerspaceRouter = { navigate };
})();
