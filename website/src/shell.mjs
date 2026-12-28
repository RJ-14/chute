export const SITE = 'https://chute.omnisyncfi.nl';
const REPO = 'https://github.com/RJ-14/chute';

/** The order is the way down: every page starts in the sky where the one before it ended. */
export const NAV = [
  ['/', 'Start'],
  ['/hands', 'What it does'],
  ['/voice', 'How it listens'],
  ['/control', 'Who decides'],
  ['/learn', 'What it learns'],
  ['/download', 'Download'],
];

/** For people who come from a search. In the menu, but not on the way down. */
const MORE = [
  ['/skydive-alternative', 'Chute or Skydive'],
  ['/windows', 'Chute on Windows'],
  ['/linux', 'Chute on Linux'],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function shell({ path, title, description, sky, body, jsonLd = [], home = false, index = true }) {
  const url = SITE + path;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${index ? 'index, follow, max-image-preview:large' : 'noindex'}" />
    <meta name="theme-color" content="${sky[0]}" />
${index ? `    <link rel="canonical" href="${url}" />\n` : ''}    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Chute" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${SITE}/assets/share.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Chute's orb hanging in a blue sky" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" type="image/svg+xml" href="/assets/logo.svg" />
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="preload" href="/assets/geist-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/site.css" />
    <link rel="expect" href="#ready" blocking="render" />
${jsonLd.map((d) => `    <script type="application/ld+json">${JSON.stringify(d)}</script>\n`).join('')}    <script src="/analytics-config.js"></script>
    <script src="/analytics.js"></script>
  </head>
  <body class="${home ? 'home' : 'deep'}" style="--sky-top: ${sky[0]}; --sky-end: ${sky[1]}">
    <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-553VDKBH" height="0" width="0" style="display: none; visibility: hidden"></iframe></noscript>
${body.trim()}
    <div class="dock">
      <p class="reply" role="status" hidden></p>
      <div class="bar">
        <nav id="menu" class="menu" aria-label="Pages" hidden>
          <ul>
${NAV.map(([href, name]) => `            <li><a href="${href}"${href === path ? ' aria-current="page"' : ''}>${name}</a></li>`).join('\n')}
          </ul>
          <ul class="menu-more">
${MORE.map(([href, name]) => `            <li><a href="${href}"${href === path ? ' aria-current="page"' : ''}>${name}</a></li>`).join('\n')}
            <li><a href="${REPO}">Source on GitHub</a></li>
            <li><a href="${REPO}/issues">Report a problem</a></li>
            <li><a href="https://omnisyncfi.nl/?utm_source=chute&amp;utm_medium=referral&amp;utm_campaign=crosspromo" data-track="CrossPromo click_omnisyncfi menu">OmniSyncFi, by the same maker</a></li>
          </ul>
        </nav>
        <form class="row" action="/download">
${home ? '' : '          <button type="button" class="orb orb-small" data-orb aria-label="Change the orb"></button>\n'}          <input type="text" id="ask" autocomplete="off" aria-label="What should I do?" placeholder="What should I do?" />
          <button type="submit" class="send" aria-label="Send" hidden><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5" /></svg></button>
          <button type="button" class="menu-button" aria-expanded="false" aria-controls="menu" aria-label="Menu"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg></button>
          <a class="button" href="/download">Download</a>
        </form>
      </div>
    </div>
    <script src="/orbs.js"></script>
    <script src="/site.js"></script>
    <span id="ready"></span>
  </body>
</html>
`;
}
