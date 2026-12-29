// A small extension that tries what it may and may not do. The test asks for the results.
let track;
const events = [];
chute.on((e) => {
  events.push(e.type);
  if (e.type !== 'pause' && e.type !== 'closed') return;
  if (window.stubborn) return;
  track?.stop();
  void chute.ask({ do: 'paused' });
});
const attempt = (work) => work().then((r) => r ?? 'done', (e) => e.name);
window.look = () => attempt(async () => {
  [track] = (await navigator.mediaDevices.getDisplayMedia({ video: true })).getVideoTracks();
  const { width, height } = track.getSettings();
  return { width, height };
});
window.limits = async () => ({
  node: `${typeof require} ${typeof process}`,
  camera: await attempt(() => navigator.mediaDevices.getUserMedia({ video: true })),
  elsewhere: await attempt(() => fetch('https://example.com')),
  local: await attempt(() => fetch('http://127.0.0.1:3847')),
  opened: Boolean(window.open('https://example.com')?.document?.body?.innerHTML),
  clipboard: await attempt(() => navigator.clipboard.readText()),
});
window.told = () => events;
window.running = () => track?.readyState;
