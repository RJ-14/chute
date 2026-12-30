// A plain window for the live tests to operate. It reports its state to the test over HTTP.
const { app, BrowserWindow } = require('electron');

const port = process.argv.find((a) => a.startsWith('--report-port='))?.split('=')[1];
const page = `<!doctype html><title>Chute Fixture</title>
<style>body{font:16px sans-serif;margin:20px}input,textarea,button{font:inherit;display:block;margin:8px 0;padding:8px;width:320px}
#list{height:90px;overflow:auto;border:1px solid #999}#list div{height:900px}</style>
<input aria-label="Full name" id="name"><textarea aria-label="Message" id="message" rows="3"></textarea>
<button id="save">Save form</button><div id="list" tabindex="0" aria-label="Long list"><div>rows</div></div>
<script>
const $ = (id) => document.getElementById(id);
const s = { clicks: 0, doubles: 0, keys: [], title: '', drag: [] };
const post = () => fetch('http://127.0.0.1:${port}/state', { method: 'POST', body: JSON.stringify({ ...s, name: $('name').value,
  message: $('message').value, scroll: $('list').scrollTop, box: ['name','message','save','list'].reduce((o, id) => {
  const r = $(id).getBoundingClientRect(); o[id] = [r.x + r.width / 2, r.y + r.height / 2]; return o; }, {}) }) });
$('save').onclick = () => { s.clicks++; document.title = 'Saved ' + $('name').value; post(); };
$('save').ondblclick = () => { s.doubles++; post(); };
addEventListener('keydown', (e) => { s.keys.push([e.ctrlKey && 'ctrl', e.metaKey && 'meta', e.shiftKey && 'shift', e.key].filter(Boolean).join('+')); post(); }, true);
for (const t of ['mousedown', 'mousemove', 'mouseup']) addEventListener(t, (e) => { if (t !== 'mousemove' || e.buttons === 1) { s.drag.push(t.slice(5)); post(); } }, true);
addEventListener('input', post, true); $('list').onscroll = post; onload = post; setInterval(post, 250);
</script>`;

app.commandLine.appendSwitch('force-renderer-accessibility');
app.whenReady().then(() => {
  const win = new BrowserWindow({ x: 60, y: 250, width: 640, height: 430, title: 'Chute Fixture', autoHideMenuBar: true, webPreferences: { webSecurity: false } });
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
  win.show();
  app.focus({ steal: true });
});
app.on('window-all-closed', () => app.quit());
