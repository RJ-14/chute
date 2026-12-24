(function () {
  'use strict';
  var REPO = 'https://github.com/RJ-14/chute';
  var ORBS = window.CHUTE_ORBS;
  var ids = Object.keys(ORBS);
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var track = window.trackChuteEvent || function () {};
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, calm ? Math.min(ms, 40) : ms); }); };
  var recall = function (key) { try { return localStorage.getItem(key); } catch (e) { return null; } };
  var keep = function (key, value) { try { localStorage.setItem(key, value); } catch (e) { /* private window */ } };

  // Sections of the old one-page site that other sites may link to.
  var old = { '#downloads': '/download', '#build': REPO + '#readme', '#providers': '/download', '#features': '/hands', '#modes': '/hands', '#skills': '/learn' }[location.hash];
  if (location.pathname === '/' && old) return location.replace(old);

  // ---------------------------------------------------------------- one orb per visitor
  var orb = $('[data-orb]');
  var style = recall('chute-orb');
  if (!ORBS[style]) style = ids[Math.floor(Math.random() * ids.length)];
  keep('chute-orb', style);
  var found = (recall('chute-orbs-found') || '').split(',').filter(function (id) { return ORBS[id]; });
  if (found.indexOf(style) < 0) found.push(style);
  keep('chute-orbs-found', found.join(','));

  function mood(state) {
    orb.innerHTML = ORBS[style][state];
  }
  mood('idle');

  orb.addEventListener('click', function () {
    var fresh = ids.filter(function (id) { return found.indexOf(id) < 0; });
    var others = fresh.length ? fresh : ids.filter(function (id) { return id !== style; });
    style = others[Math.floor(Math.random() * others.length)];
    if (found.indexOf(style) < 0) found.push(style);
    keep('chute-orb', style);
    keep('chute-orbs-found', found.join(','));
    mood('idle');
    orb.classList.remove('swing');
    void orb.offsetWidth;
    orb.classList.add('swing');
    var note = ORBS[style].name + (found.length < ids.length ? ', ' + found.length + ' of ' + ids.length : fresh.length === 1 ? '. That’s all of them.' : '');
    if ($('.found')) $('.found').textContent = note;
    else reply(note);
    track('Orb', 'change_orb', style);
  });

  if (document.body.classList.contains('home') && !calm) {
    addEventListener('pointermove', function (e) {
      var r = orb.getBoundingClientRect();
      var dx = (e.clientX - r.left - r.width / 2) / innerWidth;
      var dy = (e.clientY - r.top - r.height / 2) / innerHeight;
      orb.style.transform = 'translate(' + dx * 26 + 'px,' + dy * 18 + 'px) rotate(' + dx * 14 + 'deg)';
    });
  }

  // ---------------------------------------------------------------- the bar
  var form = $('.row');
  var ask = $('#ask');
  var send = $('.send');
  var bubble = $('.reply');
  var menu = $('#menu');
  var menuButton = $('.menu-button');
  var hide;

  function reply(text) {
    clearTimeout(hide);
    bubble.textContent = text;
    bubble.hidden = false;
    hide = setTimeout(function () { bubble.hidden = true; }, 6000);
  }
  function openMenu(open) {
    menu.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
    if (open) bubble.hidden = true;
  }
  menuButton.addEventListener('click', function () { openMenu(menu.hidden); });
  addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || menu.hidden) return;
    openMenu(false);
    menuButton.focus();
  });
  document.addEventListener('click', function (e) { if (!menu.hidden && !$('.bar').contains(e.target)) openMenu(false); });

  ask.addEventListener('input', function () {
    send.hidden = !ask.value.trim();
    mood(ask.value.trim() ? 'listening' : 'idle');
  });
  var PLACES = [
    [/\b(download|install|windows|mac|macos|linux|get chute|try)\b/, '/download'],
    [/\b(voice|talk|speak|say|hear|listen|interrupt)\b/, '/voice'],
    [/\b(safe|safety|trust|undo|privacy|private|danger|dangerous|control|stop|permission)\b/, '/control'],
    [/\b(learn|teach|skills?|shortcuts?|remember)\b/, '/learn'],
    [/\b(fast|speed|how|works?|click|what)\b/, '/hands'],
    [/\b(source|code|github)\b/, REPO],
  ];
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var text = ask.value.trim().toLowerCase();
    if (!text) return;
    mood('thinking');
    await wait(700);
    var place = PLACES.find(function (p) { return p[0].test(text); });
    if (place) {
      mood('acting');
      track('Bar', 'go', place[1]);
      await wait(350);
      location.href = place[1];
      return;
    }
    mood('question');
    reply('On your computer I’d be doing that by now. Here I’m only a website.');
    track('Bar', 'ask', 'other');
    ask.value = '';
    send.hidden = true;
    await wait(2600);
    mood('idle');
  });
  // Coming back with the browser's back button shows the page as it was left.
  addEventListener('pageshow', function (e) { if (e.persisted) mood('idle'); });

  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-track], a[data-file], #primary-download');
    if (!a) return;
    if (a.dataset.track) track.apply(null, a.dataset.track.split(' '));
    else track('Download', 'download_binary', a.dataset.file || a.dataset.platform || 'all');
  });

  // ---------------------------------------------------------------- small demonstrations
  function whenSeen(el, run) {
    var seen = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      seen.disconnect();
      run();
    }, { threshold: 0.5 });
    seen.observe(el);
  }
  function step(list, text) {
    var li = document.createElement('li');
    li.textContent = text;
    list.appendChild(li);
    return function () { li.className = 'ok'; };
  }

  var DEMOS = {
    hands: function (el) {
      var out = $('.writing', el);
      var list = $('.steps', el);
      var again = $('.again', el);
      var parts = [
        ['I’ll open the invoice, ', 'Opened “Invoice 118”'],
        ['copy the total, ', 'Copied € 118.00'],
        ['put it in your sheet ', 'Pasted into B12'],
        ['and let you know when I’m finished.', ''],
      ];
      async function run() {
        again.hidden = true;
        out.textContent = '';
        out.classList.remove('done');
        list.textContent = '';
        mood('acting');
        for (var i = 0; i < parts.length; i++) {
          for (var c of parts[i][0]) {
            out.textContent += c;
            await wait(34);
          }
          if (!parts[i][1]) continue;
          var ok = step(list, parts[i][1]);
          setTimeout(ok, calm ? 0 : 420);
        }
        out.classList.add('done');
        mood('idle');
        await wait(500);
        again.hidden = false;
      }
      again.addEventListener('click', run);
      whenSeen(el, run);
    },

    voice: function (el) {
      var talk = $('.talk', el);
      var button = $('button', el);
      var long = 'Your day looks like this. At nine you have the dentist, then a call with Sam about the budget, and then the weekly meeting, which has eleven points on the agenda. The first one is';
      var talking = false;
      var stopped = false;
      var line = function (who) {
        var p = document.createElement('p');
        p.className = who;
        talk.appendChild(p);
        return p;
      };
      async function say(p, text, pace) {
        for (var word of text.split(' ')) {
          if (stopped && p.className === 'chute') return false;
          p.textContent += (p.textContent ? ' ' : '') + word;
          await wait(pace);
        }
        return true;
      }
      button.addEventListener('click', async function () {
        if (talking) {
          stopped = true;
          return;
        }
        talking = true;
        stopped = false;
        talk.textContent = '';
        button.textContent = 'Interrupt';
        mood('acting');
        var p = line('chute');
        var finished = await say(p, long, 230);
        if (finished) {
          p.textContent += '… you’re very patient.';
        } else {
          p.textContent += '…';
          button.disabled = true;
          mood('listening');
          await wait(350);
          await say(line('you'), 'Just tell me when I can have lunch.', 150);
          mood('thinking');
          await wait(500);
          mood('acting');
          stopped = false;
          await say(line('chute'), 'Half past twelve.', 200);
          button.disabled = false;
        }
        mood('idle');
        talking = false;
        button.textContent = 'Once more';
      });
    },

    control: function (el) {
      var text = $('textarea', el);
      var verdict = $('.verdict', el);
      var yes = $('[value=yes]', el);
      var original = text.value;
      mood('question');
      text.addEventListener('input', function () {
        yes.textContent = text.value === original ? 'Send' : 'Send my version';
        yes.disabled = !text.value.trim();
        verdict.textContent = '';
      });
      el.addEventListener('submit', function (e) { e.preventDefault(); });
      el.addEventListener('click', function (e) {
        var choice = e.target.closest('button');
        if (!choice) return;
        verdict.textContent = choice.value === 'no' ? 'Then nothing leaves your computer.' : text.value === original ? 'Sent, because you said so.' : 'Sent, in your words.';
        mood(choice.value === 'no' ? 'idle' : 'acting');
      });
    },

    learn: function (el) {
      var after = $('.after', el);
      el.addEventListener('submit', async function (e) {
        e.preventDefault();
        var name = $('input', el).value.trim();
        if (!name) return;
        after.textContent = 'Got it. Now try it:';
        var p = document.createElement('p');
        p.style.paddingTop = '14px';
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'button quiet';
        button.textContent = 'Say “' + name + '”';
        p.appendChild(button);
        after.appendChild(p);
        button.addEventListener('click', async function () {
          after.textContent = '';
          var list = document.createElement('ol');
          list.className = 'steps';
          after.appendChild(list);
          mood('acting');
          for (var text of ['Opened Downloads', 'Made four folders', 'Moved 63 files']) {
            var ok = step(list, text);
            await wait(520);
            ok();
          }
          mood('idle');
          var done = document.createElement('p');
          done.textContent = 'You said ' + ((['one word.', 'two words.', 'three words.'][name.split(/\s+/).length - 1] || 'a few words.'));
          done.style.paddingTop = '10px';
          after.appendChild(done);
        });
      });
    },
  };
  document.querySelectorAll('[data-demo]').forEach(function (el) { DEMOS[el.dataset.demo](el); });

  // The names come from other people, so they are only ever added as text.
  var skills = $('.skills');
  if (skills) {
    fetch('https://skills.chute.omnisyncfi.nl/api/skills')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var names = [];
        (data.skills || []).forEach(function (s) {
          var name = String(s.appName || '').slice(0, 24);
          if (name && name !== 'Browser' && names.indexOf(name) < 0) names.push(name);
        });
        if (names.length < 2) return;
        names = names.slice(0, 3);
        skills.textContent = 'It has already been practising on ' + names.slice(0, -1).join(', ') + ' and ' + names.at(-1) + '.';
        skills.hidden = false;
      })
      .catch(function () {});
  }

  // ---------------------------------------------------------------- downloads
  var primary = $('#primary-download');
  if (primary) {
    var FILES = {
      'win-setup': /-win-x64-setup\.exe$/i, 'win-portable': /-win-x64-portable\.exe$/i,
      'mac-arm': /arm64.*\.dmg$/i, 'mac-intel': /^(?!.*arm64).*\.dmg$/i,
      'linux-appimage': /\.AppImage$/i, 'linux-deb': /\.deb$/i,
    };
    var ua = navigator.userAgent;
    var mine = /iPhone|iPad|Android/i.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? null
      : /Win/.test(ua) ? ['win-setup', 'Download for Windows'] : /Mac/.test(ua) ? ['mac-arm', 'Download for Mac'] : /Linux/.test(ua) ? ['linux-appimage', 'Download for Linux'] : null;

    var show = function (releases) {
      // Releases are marked as pre-releases, so GitHub's "latest" link does not work for them.
      var valid = releases.filter(function (r) { return !r.draft && r.tag_name; });
      if (!valid.length) return;
      var version = valid[0].tag_name;
      Object.keys(FILES).forEach(function (key) {
        var link = $('[data-file=' + key + ']');
        for (var r of valid) {
          var asset = r.assets.find(function (a) { return FILES[key].test(a.name); });
          if (!asset) continue;
          link.href = asset.browser_download_url;
          if (r !== valid[0]) link.textContent += ' (' + r.tag_name + ')';
          if (mine && mine[0] === key) {
            primary.href = asset.browser_download_url;
            primary.textContent = mine[1];
            primary.dataset.platform = key;
            version = r.tag_name;
          }
          return;
        }
        link.parentNode.removeChild(link);
      });
      $('.version').textContent = 'Version ' + version.replace(/^v/, '') + ', free and open source.' + (mine && mine[0] === 'mac-arm' ? ' For Macs with Apple silicon.' : '');
    };
    fetch('https://api.github.com/repos/RJ-14/chute/releases?per_page=10', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(show)
      .catch(function () {});
  }
})();
