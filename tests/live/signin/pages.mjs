/** Local pages for signing in. "Another site" is another local name. Nothing here is real. */
import http from 'node:http';

const page = (title, body) => `<!doctype html><meta charset=utf-8><title>${title}</title><body style="font:16px sans-serif">${body}
<script>const tell=(o)=>fetch('/typed',{method:'POST',body:JSON.stringify({page:location.pathname,...o})});
addEventListener('input',(e)=>tell({[e.target.name]:e.target.value}));addEventListener('submit',(e)=>{e.preventDefault();tell({sent:true});document.title='SENT'})</script>`;
export const PASS = 'planted-pä$S w0rd';
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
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
      // Hides its form while it waits, as many sites do. Goes on with the right password, comes back with an empty field otherwise. The next page shows what was filled in.
      '/account': page('Account', `${form}<script>document.querySelector('form').addEventListener('submit',()=>{const p=document.querySelector('[name=pass]');tell({tries:(window.n=(window.n||0)+1)});document.forms[0].hidden=true;setTimeout(()=>{if(p.value===${JSON.stringify(PASS)})location='/welcome';else{p.value='';document.forms[0].hidden=false}},1500)})</script>`),
      // The same button above the form and another form below it, and a notice that looks like a check.
      '/join': page('Join', `<button onclick="tell({wrong:'top'})">Create account</button><form><label>First name <input name=given></label><br><label>Last name <input name=family></label><br><label>Email <input name=user type=email></label><br><label>Password <input name=pass type=password></label><br><label>Repeat password <input name=again type=password></label><br><label><input type=checkbox name=terms> I agree to the Terms</label><br><label><input type=checkbox name=news checked> Send me offers and news</label><br><button>Create account</button></form><p>This site is protected by reCAPTCHA</p><button onclick="tell({wrong:'bottom'})">Submit</button><script>document.querySelector('form').addEventListener('submit',(e)=>{const f=e.target;tell({terms:f.terms.checked,news:f.news.checked});setTimeout(()=>location='/joincode',300)})</script>`),
      '/joincode': page('Confirm', `<p>We sent a code to your email</p><form><label>Verification code <input name=code></label><button>Verify</button></form><script>document.querySelector('form').addEventListener('submit',()=>setTimeout(()=>location='/joined',300))</script>`),
      '/joined': page('Joined', '<h1>Welcome</h1><button>Sign out</button>'),
      '/welcome': page('Welcome', `<h1>Welcome</h1><p>Your password is ${html(PASS)}</p><button>Sign out</button>`),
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
