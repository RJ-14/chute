"""Trains "Hey Chute" with LiveKit WakeWord, with only voices whose terms allow it, open background sound, and a limit on what the speech may cost."""
import json, logging, os, random, sys, asyncio
from pathlib import Path
os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"
for line in Path(os.environ["LIVEKIT_ENV"]).read_text().splitlines():
    k, _, v = line.partition("=")
    if v.strip(): os.environ[k.strip()] = v.strip().strip('"')
import importlib
G, V, T = (importlib.import_module(f"livekit_wakeword_bench.{m}") for m in ("generate", "voices", "tts"))
from livekit.wakeword_train import pipeline as P
from livekit.wakeword_train.config import WakeWordConfig, BENCH_CACHE

PRICE = {"rime/mistv3": 30e-6, "cartesia/sonic-3": 50e-6}  # dollars for each character
LIMIT = 2.40
SOURCES = ["musan_noise", "dns_noise", "mit_rir", "librispeech", "demand", "musan_music", "slr28_rir", "ami", "peoples_speech"]
LEDGER = Path("spent.json")

real_voices = V.load_voices
def load_voices(path=None, models=None):
    return [v for v in real_voices(path, models) if v.model in PRICE]
V.load_voices = G.load_voices = load_voices

def pick(self, rng, voices):  # the cheaper maker, with more voices, a bit more often
    m = "rime/mistv3" if rng.random() < 0.6 else "cartesia/sonic-3"
    return rng.choice([v for v in voices if v.model == m])
G.Generator._pick_voice = pick

real_make = T.Synthesizer._make_tts
def make(self, req):  # called for each request that really goes out, retries too
    spent = json.loads(LEDGER.read_text()) if LEDGER.exists() else 0.0
    spent += len(req.text) * PRICE[req.model]
    if spent > LIMIT: raise RuntimeError("BAD_REQUEST: the limit on costs is reached")
    LEDGER.write_text(json.dumps(spent))
    return real_make(self, req)
T.Synthesizer._make_tts = make

real_knobs = P._knobs
P._knobs = lambda *a, **k: {**real_knobs(*a, **k), "sources": json.dumps(SOURCES)}

cfg = WakeWordConfig(wakeword="hey chute", hard_negatives=["hey shoe", "hey you", "hey jude", "hey suit", "a chute", "he should", "hey juice", "hey cute", "hey sure", "hey school"], concurrency=4)
TEST = dict(splits__test__n_positive=150, splits__test__n_adversarial=110, splits__test__n_speech=0, splits__test__n_noise=40, splits__test__real_speech_minutes=40)

def progress(stage, done=0, total=0):
    if not total or done % max(1, total // 50) == 0: print(__import__('time').strftime('%H:%M:%S'), stage, done, total, flush=True)

def estimate():
    from livekit_wakeword_bench.config import make_config
    total = 0
    G.load_pools = lambda *a, **k: None
    for kind, split, counts in [(k, "train", dict(zip(("n_positive", "n_adversarial", "n_speech"), c))) for k, c in P._wanted(cfg).items()] + [("test", "test", {k.split("__")[-1]: v for k, v in TEST.items() if "real" not in k})]:
        knobs = {k.replace("__", "."): v for k, v in {**P._knobs(cfg, kind), **{f"splits__{split}__{a}": b for a, b in counts.items()}}.items()}
        c = make_config(cfg.wakeword, None, "small", "build", knobs); g = G.Generator(c, "/tmp/none")
        seen = {}
        for p in g.plan(split, c.splits[split]):
            if p.utt:
                for r in g._requests(p): seen[r.key()] = r
        cost = sum(len(r.text) * PRICE[r.model] for r in seen.values()); total += cost
        print(kind, split, len(seen), "requests", f"${cost:.2f}", [r.text for r in random.Random(1).sample(list(seen.values()), 6)])
    print(f"total ${total:.2f}")

if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    what = sys.argv[1]
    if what == "estimate": estimate()
    if what == "preview":
        for c in P.preview_speech(cfg): print(c.model, c.voice, c.text, c.path)
    if what == "speech": P.run_setup(cfg, progress=progress); print("done")
    if what == "test":
        P._generate(cfg, cfg.dataset_dir / "test", "test", "test", progress=progress, **TEST); print("done")
    if what == "train": print(P.run_train(cfg, progress=progress))
    if LEDGER.exists(): print("spent so far: $%.2f" % json.loads(LEDGER.read_text()))
