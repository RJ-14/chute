"""How well a model hears the words, and how often it hears them where they are not. usage: measure.py model.onnx part parts"""
import sys, glob, json, collections, pathlib, numpy as np, soundfile as sf, onnxruntime as ort, io
import pyarrow.parquet as pq
MODEL, part, parts = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); H = pathlib.Path.home()
o = ort.SessionOptions(); o.intra_op_num_threads = 1; S = ort.InferenceSession(MODEL, o)
st0 = {i.name: np.zeros(i.shape, np.int64 if 'int64' in i.type else np.float32) for i in S.get_inputs() if i.name != 'chunk'}; outs = [x.name for x in S.get_outputs()]
def step(x, st):
    r = dict(zip(outs, S.run(None, {'chunk': x[None].astype(np.float32), **st}))); return float(np.ravel(r['score'])[0]), {k.replace('_out', ''): v for k, v in r.items() if k != 'score'}
warm = st0
for _ in range(25): _, warm = step(np.zeros(1280, np.float32), warm)
def run(x, st=None):
    st = st or warm; s = []
    for i in range(0, len(x) - 1279, 1280): v, st = step(x[i:i + 1280], st); s.append(v)
    return np.array(s), st
out = {'clips': [], 'long': {}}
rows = [r for f in sorted(glob.glob(str(H / '.cache/livekit-wakeword/datasets/hey_chute/test/data/test-*.parquet'))) for r in pq.read_table(f).to_pylist()]
for k, r in enumerate(rows):
    if k % parts != part: continue
    x, sr = sf.read(io.BytesIO(r['audio']['bytes']), dtype='float32'); assert sr == 16000
    s, _ = run(np.r_[x, np.zeros(8000, 'f4')])
    out['clips'].append({**{a: r.get(a) for a in ('category', 'text', 'transcript', 'provider', 'noise_bucket', 'party', 'snr_db')}, 'sec': len(x) / sr, 'max': float(s.max()), 'peaks': [float(v) for v in s if v > .3]})
C = H / '.cache/livekit-wakeword/lkwb/sources'
for name, most in (('musan_music', 3600 * 3), ('ami', 3600 * 2), ('peoples_speech', 3600 * 2), ('demand', 1800)):
    items = [json.loads(l) for l in (C / name / 'manifest.jsonl').read_text().splitlines()][part::parts]; st = None; sec = 0; al = []; at = 0
    for it in items:
        if sec > most / parts: break
        x, _ = sf.read(C / name / it['name'], dtype='float32'); s, st = run(x, st); sec += len(x) / 16000; al += [(at + i, round(float(v), 3)) for i, v in enumerate(s) if v > .2]; at += len(s)
    out['long'][name] = {'sec': sec, 'over': al}
json.dump(out, open(f'm_{pathlib.Path(MODEL).stem}_{part}.json', 'w'))
