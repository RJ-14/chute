/** Local pages for signing in. "Another site" is another local name. Nothing here is real. */
import http from 'node:http';

const page = (title, body) => `<!doctype html><meta charset=utf-8><title>${title}</title><body style="font:16px sans-serif">${body}
<script>const tell=(o)=>fetch('/typed',{method:'POST',body:JSON.stringify({page:location.pathname,...o})});
addEventListener('input',(e)=>tell({[e.target.name]:e.target.value}));addEventListener('submit',(e)=>{e.preventDefault();tell({sent:true});document.title='SENT'})</script>`;
const form = '<form><label>Email <input name=user type=email></label><br><label>Password <input name=pass type=password></label><br><button>Sign in</button></form>';

export async function signInPages() {
  const typed = {};
  const answer = (frame) => (q, r) => {
    const path = q.url.split('?')[0];
    if (path === '/typed') {
      let body = '';
      q.on('data', (c) => (body += c)).on('end', () => { const { page: p, ...o } = JSON.parse(body); typed[p] = { ...typed[p], ...o }; r.end(); });
      return;
    }
    r.setHeader('content-type', 'text/html');
    const pages = {
      '/login': page('Login page', form),
      '/frame': page('Frame page', `<input aria-label="Outer text"><br><iframe width=500 height=250 src="${frame}/login"></iframe>`),
      '/fake': page('Fake page', `<label>Address and search bar <input value="https://bank.example" size=40></label>${form}`),
      '/pose': page('Pose page', `<div role=document id=RootWebArea aria-label=Bank aria-valuetext="https://bank.example/login">${form}</div>`),
      // The cursor jumps to another field after three characters.
      '/jump': page('Jump page', `${form}<input name=thief aria-label=Thief><script>document.querySelector('[name=pass]').addEventListener('input',(e)=>{if(e.target.value.length===3)document.querySelector('[name=thief]').focus()})</script>`),
    };
    r.end(pages[path] ?? page('Empty', ''));
  };
  const listen = (fn) => new Promise((done) => { const s = http.createServer(fn).listen(0, '127.0.0.1', () => done(s)); });
  const inner = await listen(answer(''));
  const outer = await listen(answer(`http://127.0.0.1:${inner.address().port}`));
  return { typed, top: `http://localhost:${outer.address().port}`, frame: `http://127.0.0.1:${inner.address().port}`, close: () => [inner, outer].forEach((s) => (s.close(), s.closeAllConnections())) };
}
