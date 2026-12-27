"""Runs native/linux/helper.py on a made-up desktop: which folder is shown, and are windows and password fields seen?"""
import importlib.util
import json
import os
import pathlib
import sys
import tempfile
import types

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("helper", pathlib.Path(__file__).parents[2] / "native/linux/helper.py")
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)
S = types.SimpleNamespace(SHOWING=1, FOCUSED=2, CHECKED=3, ACTIVE=4)
h.WAYLAND = False


class Node:
    def __init__(self, role, name="", kids=(), states=(1,)):
        self.role, self.name, self.kids, self.states, self.asked = role, name, list(kids), states, 0

    get_role_name = lambda self: self.role
    get_name = lambda self: self.name
    get_state_set = lambda self: types.SimpleNamespace(contains=lambda s: s in self.states)
    get_child_count = lambda self: len(self.kids)
    get_child_at_index = lambda self, i: self.kids[i]
    get_process_id = lambda self: 5

    def get_attributes(self):
        self.asked += 1


def desk(win):
    h.Atspi = types.SimpleNamespace(StateType=S, get_desktop=lambda _i: Node("desktop", kids=[Node("application", "App", [win])]))


out = {}
win = Node("frame", "W")
desk(win)
list(h.frames())
list(h.frames())
out["woken once"] = win.asked

said = """(<{'/org/gnome/Nautilus/window/1': ['file:///home/me/Work', 'file:///home/me/Tax/2026'], '/org/gnome/Nautilus/window/2': ['file:///srv/a,%20b']}>,)"""
place = {"1": "/org/gnome/Nautilus/window/1", "2": "/org/gnome/Nautilus/window/2"}
h.run = lambda *a: said if a[0] == "gdbus" else '_GTK_WINDOW_OBJECT_PATH(UTF8_STRING) = "%s"' % place[a[2]]
front = lambda wid, title, app="org.gnome.Nautilus": {"id": wid, "title": title, "app": app}
out["tabs"] = h.folder_of(front("1", "2026"), None)
out["other window"] = h.folder_of(front("2", "a, b"), None)
out["not a file manager"] = h.folder_of(front("1", "2026", "gedit"), None)

real = os.path.realpath(tempfile.mkdtemp())
button = lambda name, on=False: Node("toggle button", name, states=(1, 3) if on else (1,))
bar = lambda path: Node("file chooser", "Save As", [Node("filler", kids=[button("deeper"), *[button(n, i == 0) for i, n in enumerate(reversed(path.strip("/").split("/")))], button("File System Root")])])
out["save window"] = h.folder_of(None, bar(real)) == real
os.rmdir(real)
out["folder that is gone"] = h.folder_of(None, bar("/no/such/Gone"))

h.geometry = lambda wid: {"x": 10, "y": 20, "width": 100, "height": 40}
out["open windows"] = h.open_windows([{"id": "1", "title": "W", "app": "A", "frame": [1, 1, 20, 0]}, {"id": "2", "title": "", "app": "B", "minimized": True}])

field = lambda role: Node("frame", "W", [Node("panel", kids=[Node(role, states=(1, 2))])], (1, 4))
out["password"] = []
for role in ("password text", "entry"):
    desk(field(role))
    out["password"].append(h.password_focused())
print(json.dumps(out))
