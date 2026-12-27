"""Runs native/linux/helper.py on a made-up desktop: which page is it, and does typing stop in time?"""
import importlib.util
import json
import pathlib
import sys
import types

spec = importlib.util.spec_from_file_location("helper", pathlib.Path(__file__).parents[2] / "native/linux/helper.py")
h = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(h)
S = types.SimpleNamespace(SHOWING=1, FOCUSED=2, SENSITIVE=3)
h.Atspi = types.SimpleNamespace(StateType=S, CoordType=types.SimpleNamespace(SCREEN=0),
                                Text=types.SimpleNamespace(get_character_count=lambda n: len(n.text), get_text=lambda n, a, b: n.text[a:b]))
h.WAYLAND = False


class Node:
    focus = None
    active = "7"

    def __init__(self, role, name="", url="", kids=()):
        self.role, self.name, self.url, self.kids, self.text = role, name, url, list(kids), ""

    def get_state_set(self):
        return types.SimpleNamespace(contains=lambda s: s in (1, 3) or (s == 2 and Node.focus is self))

    get_role_name = lambda self: self.role
    get_name = lambda self: self.name
    get_description = lambda self: ""
    get_document_attributes = lambda self: {"DocURL": self.url} if self.url else {}
    get_document_attribute_value = lambda self, _k: ""
    get_child_count = lambda self: len(self.kids)
    get_child_at_index = lambda self, i: self.kids[i]
    get_extents = lambda self, _t: types.SimpleNamespace(x=0, y=0, width=9, height=9)
    get_text = lambda self: None  # an old method of another kind that hides the one with a range
    clear_cache = lambda self: None  # all that Debian 12 has

    def grab_focus(self):
        Node.focus = self


def desk(page, program=("chrome", "system")):
    Node.focus, Node.active = None, "7"
    win = Node("frame", "W", kids=[Node("entry", "Address"), page])
    h.x_windows = lambda: [{"id": "0x7", "active": True, "pid": 5, "title": "W", "app": "Chrome"}]
    h.frames = lambda: [(types.SimpleNamespace(get_process_id=lambda: 5), win, None)]
    h.program_of = lambda pid: program
    h.run = lambda *a: Node.active


def form(*more):
    return [Node("entry", "Email"), Node("password text", "Password"), *more]


typed = []


def type_key(*args, text=None):
    typed.append(args)
    if text and lost.get(text, 0) > 0:
        lost[text] -= 1
    elif text and Node.focus:
        Node.focus.text += text
        if after[0] and len(Node.focus.text) == after[0]:
            Node.active = "8"
    return True


after = [0]
lost = {}
h.type_key = type_key
A = "https://a.example/login"
out = {}
desk(Node("document web", "", A, form()))
seen = h.identify({})
out["plain"] = seen
secret = next(f["ref"] for f in seen["fields"] if f["kind"] == "password")
want = {"app": "chrome", "publisher": "system", "top": A, "frame": A}
fill = lambda **k: h.fill_secret({**{"ref": secret, "text": "pä$s w", "expect": want, "password": True, "enter": True}, **k})
out["all"] = [fill(), Node.focus.text, typed[-1][-1]]
desk(Node("document web", "", A, form()))
lost["ä"] = 2
out["lost letter"] = [fill(), Node.focus.text, typed[-1][-1]]
desk(Node("document web", "", A, form()))
lost["w"] = 1
typed.clear()
out["incomplete"] = [fill(), any(t[-1] == "Return" for t in typed)]
desk(Node("document web", "", A, form()))
after[0] = 3
out["window opened"] = [fill(), Node.focus.text]
after[0] = 0
desk(Node("document web", "", "https://evil.example/", form()))
out["other page"] = [fill(), Node.focus]
desk(Node("document web", "", A, [Node("entry", "x"), Node("document web", "", "https://f.example/", form())]))
out["frame"] = h.identify({})["page"]
desk(Node("document web", "", A, [Node("document web", "", "", form())]))
out["nameless frame"] = h.identify({}).get("disagree")
desk(Node("document web", "", A, [Node("document web", "", A, form())]), ("firefox", "system"))
out["firefox frame"] = h.identify({}).get("disagree")
desk(Node("document web", "", A, form()), ("chrome", ""))
out["fake chrome"] = h.identify({})["app"]
desk(Node("document web", "", A, form()))
page = h.look_at_fields()["fields"]
page[0]["node"].text = "ada@example.com"
out["filled field"] = [f["empty"] for f in h.identify({})["fields"]]
out["value"] = h.text_value(page[0]["node"], 3)
print(json.dumps(out))
