import { SITE } from './shell.mjs';
import { FOUND } from './found.mjs';
const REPO = 'https://github.com/RJ-14/chute';

const next = (href, text) => `<p class="next"><a href="${href}">${text}</a></p>`;

const FAQ = [
  ['Is this like OpenAI’s Skydive?', 'Same idea: an assistant that uses your computer for you. Chute is open source, runs on Windows, macOS and Linux, and works with the AI model you choose. The page “Chute or Skydive” compares them.'],
  ['Which model should I pick?', 'A paid one for real work. The free ones are fine for a first look, but they keep Chute waiting. Models on your own computer work too, if it is strong enough.'],
  ['macOS says Chute is damaged.', 'It is not, but it is not signed by Apple either. Move Chute to Applications, then run this once in Terminal: xattr -cr /Applications/Chute.app'],
  ['What does it send?', 'What it sees goes to the AI models you choose, and answers it reads aloud go to the voice you choose. Both can run on your own computer. Your keys stay encrypted on your computer. Anonymous usage counts can be switched off under System.'],
];

export const PAGES = [
  {
    file: 'index.html', path: '/', home: true,
    title: 'Chute: open-source Skydive alternative for Windows, Mac and Linux',
    description: 'Tell your computer what to do, and Chute clicks and types for you. A free, open-source alternative to OpenAI’s Skydive, with the AI model you choose.',
    sky: ['#2459c4', '#4a82e3'],
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Chute', url: `${SITE}/` }, {
      '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Chute', applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Windows, macOS, Linux', url: `${SITE}/`, downloadUrl: `${REPO}/releases`, license: 'https://opensource.org/licenses/MIT',
      description: 'Experimental open-source desktop assistant that clicks, types and talks. An alternative to OpenAI’s Skydive for Windows, macOS and Linux.',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, author: { '@type': 'Person', name: 'RJ-14', url: 'https://omnisyncfi.nl' },
    }],
    body: `
    <div class="clouds" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <main class="hero">
      <button type="button" class="orb orb-big" data-orb aria-label="Change the orb"></button>
      <p class="found" role="status"></p>
      <h1>Tell your computer what to do.</h1>
      <p class="what">A free, <a href="/skydive-alternative">open-source alternative to OpenAI’s Skydive</a>, for <a href="/windows">Windows</a>, macOS and <a href="/linux">Linux</a>.</p>
      <p><a href="/hands">See what happens</a></p>
    </main>`,
  },
  {
    file: 'hands.html', path: '/hands',
    title: 'What Chute does: it starts before it has finished answering',
    description: 'Chute clicks and types in your own apps, and begins while the AI model is still writing its answer.',
    sky: ['#4a82e3', '#80adf0'],
    body: `
    <main>
      <section class="lead">
        <div>
          <h1>It starts before it’s done talking.</h1>
          <p>Most assistants finish their answer first. Keep an eye on both halves.</p>
        </div>
        <div class="surface demo-hands" data-demo="hands">
          <p class="writing" aria-label="What the model is writing"></p>
          <ol class="steps" aria-label="What Chute is doing"></ol>
          <button type="button" class="again" hidden>Once more</button>
        </div>
      </section>
      <p class="drift">It doesn’t just squint at pixels. It knows a button is a button.</p>
      <p class="drift">Change your mind halfway. It goes along.</p>
      ${next('/voice', 'What if you just talk to it?')}
    </main>`,
  },
  {
    file: 'voice.html', path: '/voice',
    title: 'How Chute listens: talk over it and it stops',
    description: 'Talk to your computer and interrupt whenever you like. Chute shows your words as you say them.',
    sky: ['#80adf0', '#a0c3f4'],
    body: `
    <main>
      <section class="lead">
        <div>
          <h1>Go on, interrupt it.</h1>
          <p>It won’t mind.</p>
        </div>
        <div class="surface demo-voice" data-demo="voice">
          <div class="talk" aria-live="polite"></div>
          <button type="button" class="button">Hear it out</button>
        </div>
      </section>
      <p class="drift">You see your words while you’re still saying them.</p>
      <p class="drift">It has a lot of voices. Some of them never leave your computer.</p>
      ${next('/control', 'And if it’s about to press Send?')}
    </main>`,
  },
  {
    file: 'control.html', path: '/control',
    title: 'Who decides: Chute asks before it sends, pays or deletes',
    description: 'Chute asks before anything is sent, paid or deleted. Change the text, or say no.',
    sky: ['#a0c3f4', '#bfd7f7'],
    body: `
    <main>
      <section class="lead">
        <div>
          <h1>You get the last word.</h1>
          <p>Literally. Change it.</p>
        </div>
        <form class="surface demo-control" data-demo="control">
          <label for="draft">Send this message?</label>
          <textarea id="draft" rows="3">Hi Sam, I can’t make it tonight. Sorry!</textarea>
          <p class="verdict" role="status"></p>
          <div class="choices">
            <button type="button" class="button quiet" value="no">Don’t send</button>
            <button type="button" class="button" value="yes">Send</button>
          </div>
        </form>
      </section>
      <p class="drift">It starts out only pretending. You decide when it’s real.</p>
      <p class="drift">One key stops everything. Some things it can even take back.</p>
      ${next('/learn', 'Now teach it something')}
    </main>`,
  },
  {
    file: 'learn.html', path: '/learn',
    title: 'What Chute learns: name a task, then just say the name',
    description: 'Save a finished task under a name. Next time, saying the name is enough.',
    sky: ['#bfd7f7', '#d9e7fa'],
    body: `
    <main>
      <section class="lead">
        <div>
          <h1>Explain it once.</h1>
          <p>Chute just sorted a messy folder. What would you call that?</p>
        </div>
        <form class="surface demo-learn" data-demo="learn">
          <label for="task-name">Name this task</label>
          <div class="name"><input id="task-name" type="text" maxlength="28" value="Tidy up" autocomplete="off" /><button class="button">Save</button></div>
          <div class="after" role="status"></div>
        </form>
      </section>
      <p class="drift">Give it an app it has never seen. It takes notes.</p>
      <p class="drift skills" hidden></p>
      ${next('/download', 'You’ve seen enough')}
    </main>`,
  },
  {
    file: 'download.html', path: '/download',
    title: 'Download Chute for Windows, macOS and Linux',
    description: 'Download Chute, the free and open-source desktop assistant, for Windows, macOS and Linux. Early alpha.',
    sky: ['#d9e7fa', '#eef4fc'],
    jsonLd: [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: FAQ.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })),
    }],
    body: `
    <main class="landing">
      <section class="get">
        <h1>Your turn.</h1>
        <p><a class="button large" id="primary-download" href="${REPO}/releases">See all downloads</a></p>
        <p class="version">Free and open source.</p>
        <dl class="files">
          <div><dt>Windows</dt><dd><a data-file="win-setup" href="${REPO}/releases">Installer</a><a data-file="win-portable" href="${REPO}/releases">Portable</a></dd></div>
          <div><dt>macOS</dt><dd><a data-file="mac-arm" href="${REPO}/releases">Apple silicon</a><a data-file="mac-intel" href="${REPO}/releases">Intel</a></dd></div>
          <div><dt>Linux</dt><dd><a data-file="linux-appimage" href="${REPO}/releases">AppImage</a><a data-file="linux-deb" href="${REPO}/releases">Debian package</a></dd></div>
        </dl>
      </section>
      <section class="ground">
        <div class="know">
          <h2>Before you jump</h2>
          <p>This is an early alpha that can move your mouse and type for you. It starts in preview, so nothing happens until you allow it. Stay with it, and press <kbd>Esc</kbd> to stop.</p>
          <div class="faq">
${FAQ.map(([q, a]) => `            <details><summary>${q}</summary><p>${a.replace(/(xattr .*)$/, '<code>$1</code>')}</p></details>`).join('\n')}
          </div>
          <p class="more">More about Chute <a href="/windows">on Windows</a>, <a href="/linux">on Linux</a>, and <a href="/skydive-alternative">next to Skydive</a>.</p>
          <p class="more"><a href="${REPO}#readme">Everything else is in the readme</a></p>
        </div>
      </section>
    </main>`,
  },
  ...FOUND,
];
