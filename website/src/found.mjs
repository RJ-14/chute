/** Pages for people who search for something like Skydive. Each answers its own question; facts about Skydive are OpenAI's own, with their date. */
import { SITE } from './shell.mjs';
const REPO = 'https://github.com/RJ-14/chute';
const OPENAI = 'https://openai.com/index/meet-skydive/';

const trail = (path, name) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Chute', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name, item: SITE + path }],
});
const row = (what, chute, skydive) => `              <tr><th scope="row">${what}</th><td>${chute}</td><td>${skydive}</td></tr>`;

export const FOUND = [
  {
    file: 'skydive-alternative.html', path: '/skydive-alternative',
    title: 'An open-source alternative to OpenAI’s Skydive: Chute',
    description: 'Chute and OpenAI’s Skydive compared: systems, AI models, price, source code and control. Chute is free, open source, and also runs on Linux.',
    sky: ['#a0c3f4', '#e6effb'],
    jsonLd: [trail('/skydive-alternative', 'Chute or Skydive')],
    body: `
    <main class="read">
      <h1>An open-source alternative to Skydive.</h1>
      <p>Skydive is OpenAI’s assistant that uses your computer for you. Chute does the same kind of work, but the code is open, you choose the AI model, and it also runs on Linux.</p>
      <h2>Chute or Skydive</h2>
      <div class="surface compare">
        <table>
          <thead><tr><td></td><th scope="col">Chute</th><th scope="col">Skydive</th></tr></thead>
          <tbody>
${[
    row('Runs on', '<a href="/windows">Windows</a>, macOS and <a href="/linux">Linux</a>', 'Windows and macOS, in the ChatGPT app'),
    row('AI model', 'Yours: Claude, GPT, Gemini and others, or one on your own computer', 'OpenAI’s own'),
    row('Price', 'Free. You pay the AI provider you pick, if it is a paid one', 'Part of ChatGPT Pro and Business Premium, with a number of hours a week'),
    row('Where', 'Everywhere', 'Pro is not available yet in the European Economic Area, the UK and Switzerland. Business Premium is'),
    row('Source code', `<a href="${REPO}">Open, MIT License</a>`, 'Not published'),
    row('State', 'Early alpha, by one maker', 'A product of OpenAI'),
  ].join('\n')}
          </tbody>
        </table>
      </div>
      <p class="small">The systems, plans and countries come from <a href="${OPENAI}">OpenAI’s announcement</a>, as it was on 28 December 2026. They can change quickly.</p>
      <h2>When Skydive is the better choice</h2>
      <p>If you already pay for it and it works where you live, start there. A whole company stands behind it, and there is nothing to set up. Chute is young, makes mistakes, and needs a key for an AI model before it is any good.</p>
      <h2>When Chute is</h2>
      <ul>
        <li>You use Linux.</li>
        <li>You want to pick the model, or keep everything on your own computer with Ollama.</li>
        <li>You want to read the code, or change it.</li>
        <li>You want to decide for yourself which apps, websites and folders it stays out of.</li>
      </ul>
      <p class="go"><a class="button large" href="/download">Download Chute</a></p>
      <p class="small">Chute is an independent project. It is not made by, or connected to, OpenAI.</p>
    </main>`,
  },
  {
    file: 'windows.html', path: '/windows',
    title: 'Skydive alternative for Windows: Chute, free and open source',
    description: 'Let an AI model of your choice click and type in your Windows apps. Chute is free, open source and needs no ChatGPT plan. How to install and start.',
    sky: ['#80adf0', '#d9e7fa'],
    jsonLd: [trail('/windows', 'Chute on Windows')],
    body: `
    <main class="read">
      <h1>A Skydive alternative for Windows.</h1>
      <p>OpenAI’s Skydive reached Windows on 18 December 2026, for some ChatGPT plans. Chute runs on Windows 10 and 11 without a ChatGPT plan, with the AI model you choose.</p>
      <p class="go"><a class="button large" href="/download">Download for Windows</a></p>
      <h2>Getting started</h2>
      <ol>
        <li>Take the installer, or the portable version if you would rather not install anything. Both are for 64-bit Intel and AMD computers.</li>
        <li>Windows may warn about an unknown publisher, because Chute has no paid certificate. The <a href="${REPO}">source code</a> is open, so you can also build it yourself.</li>
        <li>Pick a model and paste its key. The free ones are fine for a first look.</li>
        <li>Press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Space</kbd> and say what you want.</li>
      </ol>
      <h2>What it does on Windows</h2>
      <p>Chute reads the names of buttons and fields from Windows itself, next to a picture of the screen. So it presses the button called Save, not a spot that looks like one. It also works across several screens and on very wide ones.</p>
      <p>Your keys are encrypted with Windows’ own protection, on your computer.</p>
      <h2>Before it does anything</h2>
      <p>It starts in preview and only shows what it would do. After that it asks before it sends, pays or deletes, and <kbd>Esc</kbd> stops it. It is an early alpha, so stay with it while it works.</p>
      <p><a href="/skydive-alternative">See Chute next to Skydive</a></p>
    </main>`,
  },
  {
    file: 'linux.html', path: '/linux',
    title: 'Skydive alternative for Linux: Chute, free and open source',
    description: 'OpenAI’s Skydive is for Windows and macOS. Chute clicks and types in your Linux apps with the AI model you choose. AppImage and .deb, X11 and Wayland.',
    sky: ['#80adf0', '#d9e7fa'],
    jsonLd: [trail('/linux', 'Chute on Linux')],
    body: `
    <main class="read">
      <h1>A Skydive alternative for Linux.</h1>
      <p>OpenAI’s announcement of Skydive does not mention Linux. Chute runs on it, is open source, and works with the AI model you choose, also one on your own computer.</p>
      <p class="go"><a class="button large" href="/download">Download for Linux</a></p>
      <h2>Getting started</h2>
      <p>There is an AppImage and a Debian package, for 64-bit Intel and AMD computers. Chute uses a few small tools of your system to click, type and read the screen.</p>
      <p>On X11:</p>
      <pre>sudo apt install xdotool xclip x11-utils libgtk-3-bin python3-gi gir1.2-atspi-2.0</pre>
      <p>On Wayland:</p>
      <pre>sudo apt install ydotool wl-clipboard libgtk-3-bin python3-gi gir1.2-atspi-2.0</pre>
      <p>Restart a browser that was already open once, so Chute can read its buttons.</p>
      <h2>Without the cloud</h2>
      <p>Start <a href="https://ollama.com/download">Ollama</a> and Chute can use a model on your own computer. <code>qwen2.5vl:7b</code> looks at a picture of the screen. <code>qwen2.5:14b</code> only gets the names of buttons and fields, so no picture is needed. Without a graphics card this is slow.</p>
      <h2>What to expect</h2>
      <p>X11 works best. Signing in to websites for you needs it. The test computers run on X11, so on Wayland and less common desktops you may be the first to try something. <a href="${REPO}/issues">Tell us what breaks</a>.</p>
      <p>It is an early alpha. It starts in preview, asks before it sends, pays or deletes, and stops when you press <kbd>Esc</kbd>.</p>
      <p><a href="/skydive-alternative">See Chute next to Skydive</a></p>
    </main>`,
  },
  {
    file: '404.html', path: '/404', index: false,
    title: 'Nothing here: Chute',
    description: 'This page does not exist.',
    sky: ['#4a82e3', '#a0c3f4'],
    body: `
    <main class="read">
      <h1>Nothing here but sky.</h1>
      <p>This page does not exist. <a href="/">Go back to the start</a>, or <a href="/download">download Chute</a>.</p>
    </main>`,
  },
];
