#!/usr/bin/env python3
"""Chute Linux helper: AT-SPI2 accessibility + window list in one warm process.

Protocol: one JSON object per line on stdin {id, op, ...}; one per line on stdout {id, ok, data|error}.
Coordinates are physical pixels. Input goes through xdotool/ydotool from the Electron side.
"""
import json
import os
import re
import subprocess
import sys
import time
from urllib.parse import unquote

try:
    import gi

    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi

    Atspi.init()
    # A hung application must not take the whole inspection down with it.
    Atspi.set_timeout(250, 1000)
    ATSPI_ERROR = None
except Exception as exc:  # noqa: BLE001 - any import problem means "no accessibility here"
    Atspi = None
    ATSPI_ERROR = "Accessibility is unavailable: install gir1.2-atspi-2.0 and python3-gi (%s)" % exc

OWN_PIDS = {int(p) for p in os.environ.get("CHUTE_OWN_PIDS", "").split(",") if p.isdigit()} | {os.getpid()}
WAYLAND = os.environ.get("XDG_SESSION_TYPE") == "wayland" or (
    bool(os.environ.get("WAYLAND_DISPLAY")) and os.environ.get("XDG_SESSION_TYPE") != "x11"
)

# Role names shared with the Windows (UIA) and macOS (AX) drivers.
ROLES = {
    "push button": "Button", "button": "Button", "toggle button": "Button", "push button menu": "Button",
    "link": "Hyperlink", "entry": "Edit", "password text": "Edit", "text": "Edit", "spin button": "Spinner",
    "combo box": "ComboBox", "check box": "CheckBox", "switch": "CheckBox", "radio button": "RadioButton",
    "page tab": "TabItem", "menu": "MenuItem", "menu item": "MenuItem", "check menu item": "MenuItem",
    "radio menu item": "MenuItem", "tree item": "TreeItem", "list item": "ListItem", "table cell": "DataItem",
    "column header": "HeaderItem", "slider": "Slider", "label": "Text", "static": "Text", "heading": "Header",
}
INTERACTIVE = set(ROLES.values()) - {"Text", "Header"}


def run(*args):
    try:
        out = subprocess.run(args, capture_output=True, text=True, timeout=1)
        return out.stdout.strip() if out.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def x_windows():
    """Stacking order, front first, from the window manager (X11 only)."""
    if WAYLAND:
        return []
    out = run("xprop", "-root", "_NET_CLIENT_LIST_STACKING", "_NET_ACTIVE_WINDOW")
    ids, active = [], None
    for line in out.splitlines():
        values = [v.strip().split(",")[0] for v in line.split("#")[-1].split(", ")] if "#" in line else []
        if line.startswith("_NET_CLIENT_LIST_STACKING"):
            ids = [v for v in values if v.startswith("0x")]
        elif line.startswith("_NET_ACTIVE_WINDOW") and values:
            active = values[0]
    windows = []
    for wid in reversed(ids[-20:]):
        props = run("xprop", "-id", wid, "_NET_WM_PID", "WM_CLASS", "_NET_WM_NAME", "WM_NAME", "_NET_WM_STATE",
                    "_NET_FRAME_EXTENTS", "_GTK_FRAME_EXTENTS")
        info = {"id": wid, "active": active is not None and int(wid, 16) == int(active, 16), "pid": 0, "title": "", "app": ""}
        for line in props.splitlines():
            if " = " not in line:
                continue
            key, value = line.split(" = ", 1)
            if key.startswith("_NET_WM_PID"):
                info["pid"] = int(value)
            elif key.startswith("WM_CLASS"):
                info["app"] = value.split(", ")[-1].strip('"')
            elif key.startswith("_NET_WM_STATE"):
                info["minimized"] = "_NET_WM_STATE_HIDDEN" in value
            elif "FRAME_EXTENTS" in key:
                info["shadow" if key.startswith("_GTK") else "frame"] = [int(v) for v in value.split(",") if v.strip().isdigit()]
            elif "NAME" in key and not info["title"]:
                info["title"] = value.strip('"').replace('\\"', '"')
        if info["pid"] not in OWN_PIDS:
            windows.append(info)
    return windows


def geometry(wid):
    if not wid:
        return None
    values = dict(l.split("=", 1) for l in run("xdotool", "getwindowgeometry", "--shell", wid).splitlines() if "=" in l)
    try:
        return {"x": int(values["X"]), "y": int(values["Y"]), "width": int(values["WIDTH"]), "height": int(values["HEIGHT"])}
    except (KeyError, ValueError):
        return None


def turn_on():
    """Browsers only look at their start whether anybody wants their pages described. On most desktops the answer is no until a program says so."""
    where = ("gdbus", "call", "--session", "--dest", "org.a11y.Bus", "--object-path", "/org/a11y/bus", "--method")
    if "false" in run(*where, "org.freedesktop.DBus.Properties.Get", "org.a11y.Status", "IsEnabled"):
        run(*where, "org.freedesktop.DBus.Properties.Set", "org.a11y.Status", "IsEnabled", "<true>")


WOKEN = set()


def wake(pid, win):
    """Chromium shows nothing inside its windows before somebody asks for what only a screen reader wants to know."""
    if pid in WOKEN:
        return
    try:
        win.get_attributes()
        WOKEN.add(pid)
    except Exception:  # noqa: BLE001 - asked again at the next look
        pass


def frames():
    """Top-level accessible windows of other applications."""
    if Atspi is None:
        return
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        try:
            app = desktop.get_child_at_index(i)
            if app is None:
                continue
            pid = app.get_process_id()
            if pid in OWN_PIDS:
                continue
            for j in range(app.get_child_count()):
                win = app.get_child_at_index(j)
                if win is not None:
                    wake(pid, win)
                    yield app, win, win.get_state_set()
        except Exception:  # noqa: BLE001 - applications disappear while we look
            continue


def outer(window):
    """Where a window is, with the frame around it that shows the title; the size X gives is that of the contents."""
    box = geometry(window["id"])
    if not box:
        return None
    left, right, top, bottom = (window.get("frame") or [0, 0, 0, 0])[:4]
    return {"x": box["x"] - left, "y": box["y"] - top, "width": box["width"] + left + right, "height": box["height"] + top + bottom}


def screen_size():
    """All displays together; None where the desktop does not tell."""
    size = [] if WAYLAND else run("xdotool", "getdisplaygeometry").split()
    return {"width": int(size[0]), "height": int(size[1])} if len(size) == 2 else None


def all_windows():
    """Everything on screen but Chute, front first. Used to black out hidden apps; without bounds there is no screenshot."""
    if WAYLAND:
        if Atspi is None:
            raise RuntimeError("The window list is not available")
        return [{"app": app.get_name() or "", "title": win.get_name() or "", "solid": False}
                for app, win, states in frames() if states.contains(Atspi.StateType.SHOWING)]
    result = []
    for w in x_windows():
        if w.get("minimized"):
            continue
        box = outer(w)
        item = {"app": w["app"], "title": w["title"], "solid": True}
        if box:
            item["bounds"] = box
            # A shadow is not solid.
            item["solid"] = not w.get("shadow")
        result.append(item)
    return result


def running_apps():
    """Names of the applications with a window, also a minimized one."""
    if WAYLAND:
        return sorted({app.get_name() or "" for app, _win, _states in frames()} - {""})
    return sorted({w["app"] for w in x_windows()} - {""})


def keeps_awake():
    """Whether some program keeps the screen on, as a video does; None when the desktop does not tell."""
    for service, path, method, flag in (
        ("org.gnome.SessionManager", "/org/gnome/SessionManager", "org.gnome.SessionManager.IsInhibited", "uint32 8"),
        ("org.kde.Solid.PowerManagement.PolicyAgent", "/org/kde/Solid/PowerManagement/PolicyAgent",
         "org.kde.Solid.PowerManagement.PolicyAgent.HasInhibition", "uint32 4"),
    ):
        said = run("gdbus", "call", "--session", "--dest", service, "--object-path", path, "--method", method, flag)
        if said:
            return "true" in said
    return None


def rect(node):
    e = node.get_extents(Atspi.CoordType.SCREEN)
    return {"x": e.x, "y": e.y, "width": e.width, "height": e.height}


def target():
    """(app name, title, accessible window, bounds, is foreground, all windows)."""
    windows = x_windows()
    front = next((w for w in windows if w["active"]), None)
    foreground = front is not None or not windows
    front = front or (windows[0] if windows else None)
    chosen = active = None
    for app, win, states in frames():
        if front:
            if app.get_process_id() == front["pid"] and (chosen is None or win.get_name() == front["title"]):
                chosen = (app, win)
        elif states.contains(Atspi.StateType.ACTIVE):
            active = (app, win)
    chosen = chosen or active
    title = front["title"] if front else (chosen[1].get_name() if chosen else "Desktop")
    name = front["app"] if front else (chosen[0].get_name() if chosen else "linux")
    bounds = geometry(front["id"]) if front else (rect(chosen[1]) if chosen else None)
    return name, title, chosen[1] if chosen else None, bounds, foreground, windows


def text_value(node, limit):
    try:
        # By its interface: on the node itself, "get_text" is an older method without a range.
        count = Atspi.Text.get_character_count(node)
        return Atspi.Text.get_text(node, 0, min(count, limit)) if count > 0 else ""
    except Exception:  # noqa: BLE001 - not a text widget
        return ""


def first_text(node, depth=0):
    """What a row or button without a name of its own shows."""
    if depth > 2:
        return ""
    for i in range(min(node.get_child_count(), 6)):
        child = node.get_child_at_index(i)
        if child is None:
            continue
        name = child.get_name() if child.get_role_name() in ("label", "static", "text", "icon", "image") else ""
        name = name or first_text(child, depth + 1)
        if name:
            return name
    return ""


def chosen_in(node):
    """GTK says it of the box itself, a browser of the list in it."""
    for one in (node, node.get_child_at_index(0) if node.get_child_count() else None):
        try:
            name = Atspi.Selection.get_selected_child(one, 0).get_name()
            if name:
                return name
        except Exception:  # noqa: BLE001 - nothing chosen here
            continue
    # A browser writes this character where a list is.
    return text_value(node, 80).replace("\ufffc", "").strip()


def number_of(node):
    try:
        return "%g" % Atspi.Value.get_current_value(node)
    except Exception:  # noqa: BLE001 - has no number
        return ""


def open_windows(windows):
    result = []
    for w in windows[:15]:
        item = {"title": w["title"] or w["app"], "processName": w["app"]}
        # A minimized window keeps its old place, where something else is now.
        box = None if w.get("minimized") else outer(w)
        if box:
            item["bounds"] = box
        result.append(item)
    return result


def folder_in_dialog(window):
    """The folder a GTK window to open or save shows: the button that is pressed, and those of the folders around it."""
    queue, visited = [window], 0
    while queue and visited < 400:
        node = queue.pop(0)
        visited += 1
        kids = [c for c in (node.get_child_at_index(i) for i in range(min(node.get_child_count(), 100))) if c]
        row = [(c.get_name() or "", c.get_state_set().contains(Atspi.StateType.CHECKED)) for c in kids if c.get_role_name() == "toggle button"]
        pressed = next((i for i, (_name, on) in enumerate(row) if on), None)
        if pressed is not None:
            # From the inside out, up to the one for the whole disk, whose name is in the user's language.
            names = [n for n, _on in row[pressed:]]
            path = "/" + "/".join(reversed(names[:-1]))
            return path if os.path.isdir(path) else names[0]
        queue += kids
    return ""


def folder_of(front, window):
    """The folder a file manager, or a window to open or save, shows. A title only gives its name, and many folders share one."""
    try:
        if window is not None and window.get_role_name() == "file chooser":
            return folder_in_dialog(window)
        place = run("xprop", "-id", front["id"], "_GTK_WINDOW_OBJECT_PATH").split(" = ")[-1].strip('"') if front else ""
        if not place.startswith("/") or front["app"].split(".")[-1].lower() not in ("nautilus", "nemo", "caja"):
            return ""
        said = run("gdbus", "call", "--session", "--dest", "org.freedesktop.FileManager1", "--object-path", "/org/freedesktop/FileManager1",
                   "--method", "org.freedesktop.DBus.Properties.Get", "org.freedesktop.FileManager1", "OpenWindowsWithLocations")
        # (<{'/org/gnome/Nautilus/window/1': ['file:///home/me/Tax']}>,), with every tab of the window.
        tabs = re.search(re.escape("'%s': [" % place) + r"(.*?)\](?:, '/|\})", said)
        paths = {unquote(u) for u in re.findall(r"""['"]file://(/.*?)['"](?=, |$)""", tabs.group(1))} if tabs else set()
        named = [p for p in paths if os.path.basename(p) == front["title"]]
        return named[0] if len(named) == 1 else paths.pop() if len(paths) == 1 else ""
    except Exception:  # noqa: BLE001 - then the title has to do
        return ""


def inspect(cmd):
    budget = cmd.get("budgetMs", 400) / 1000.0
    limit = int(cmd.get("limit", 90))
    name, title, window, bounds, foreground, windows = target()
    result = {
        "windowTitle": title, "processName": name, "isForeground": foreground, "windowBounds": bounds, "nodes": [],
        "truncated": False,
        "openWindows": open_windows(windows),
    }
    folder = folder_of(next((w for w in windows if w["active"]), windows[0] if windows else None), window)
    if folder:
        result["folder"] = folder
    if window is None:
        if Atspi is None:
            result["trusted"] = False
        return result
    start = time.monotonic()
    queue, found, visited = [(window, 0)], [], 0
    head = 0
    while head < len(queue):
        if time.monotonic() - start > budget or visited > 2500 or len(found) >= limit * 3:
            result["truncated"] = True
            break
        node, depth = queue[head]
        head += 1
        visited += 1
        try:
            states = node.get_state_set()
            if depth > 0 and not states.contains(Atspi.StateType.SHOWING):
                continue
            raw = node.get_role_name()
            role = ROLES.get(raw, "")
            if raw == "document web" and "activeUrl" not in result:
                url = (node.get_document_attributes() or {}).get("DocURL") or node.get_document_attribute_value("URI")
                if url:
                    result["activeUrl"] = url
            if role and depth > 0:
                label = node.get_name() or node.get_description() or ""
                value = text_value(node, 80) if role == "Edit" and raw != "password text" else ""
                if role == "ComboBox":
                    value = chosen_in(node)[:80]
                elif role == "Slider":
                    value = number_of(node)
                if not label and role == "Edit":
                    label = "Text field"
                elif not label and role in ("ListItem", "DataItem", "Hyperlink", "Button"):
                    label = first_text(node)
                box = rect(node)
                if label and box["width"] > 4 and box["height"] > 4:
                    enabled = states.contains(Atspi.StateType.SENSITIVE) or states.contains(Atspi.StateType.ENABLED)
                    focused = states.contains(Atspi.StateType.FOCUSED)
                    item = {"role": role, "name": label[:120], "bounds": box, "enabled": enabled, "focused": focused}
                    if value:
                        item["value"] = value
                    if role in ("CheckBox", "RadioButton"):
                        item["checked"] = states.contains(Atspi.StateType.CHECKED)
                    rank = 0 if focused else 1 if role in INTERACTIVE and enabled else 2
                    found.append((rank, len(found), item))
            if depth < 30:
                for i in range(min(node.get_child_count(), 200)):
                    child = node.get_child_at_index(i)
                    if child is not None:
                        queue.append((child, depth + 1))
        except Exception:  # noqa: BLE001 - widgets disappear while we look
            continue
    found.sort(key=lambda f: (f[0], f[1]))
    result["nodes"] = [dict(item, id="atspi-%d" % i) for i, (_, _, item) in enumerate(found[:limit])]
    return result


def fingerprint():
    name, title, window, bounds, foreground, windows = target()
    parts = [name, title, str(bounds), str(len(windows))]
    if window is not None:
        # Shallow on purpose: enough to notice a dialog, a new view or a changed field.
        queue, seen = [window], 0
        while queue and seen < 60:
            node = queue.pop(0)
            seen += 1
            try:
                states = node.get_state_set()
                parts.append("%s:%s:%d" % (node.get_role_name(), node.get_name(), node.get_child_count()))
                if states.contains(Atspi.StateType.FOCUSED):
                    parts.append("focus:" + text_value(node, 80))
                queue += [c for c in (node.get_child_at_index(i) for i in range(min(node.get_child_count(), 20))) if c]
            except Exception:  # noqa: BLE001
                continue
    return {"value": "|".join(parts), "processName": name, "isForeground": foreground, "windowBounds": bounds}


def find_window(cmd):
    """The X11 window id to activate, or None when nothing matches."""
    # A window often has another name than its application: "Files" is org.gnome.Nautilus.
    known = (find_app(cmd) or {}).get("desktopId", "").lower()
    app, title = cmd.get("appName", "").lower(), cmd.get("titleContains", "").lower()
    windows = x_windows()
    named = [w for w in windows if app and (app in w["app"].lower() or w["app"].lower() == known or app in w["title"].lower())]
    best = next((w for w in named if title and title in w["title"].lower()), None) or (named[0] if named else None)
    best = best or next((w for w in windows if title and title in w["title"].lower()), None)
    return {"windowId": str(int(best["id"], 16)), "title": best["title"], "processName": best["app"]} if best else None


# What the same program is called on other systems, or in short.
OTHER_NAMES = {"vscode": "visual studio code", "vs code": "visual studio code", "edge": "microsoft edge", "msedge": "microsoft edge", "chrome": "google chrome"}


def find_app(cmd):
    """The .desktop entry to start for an application name."""
    query = cmd.get("appName", "").lower().strip()
    if query in ("finder", "explorer", "file explorer", "files", "file manager"):
        usual = run("xdg-mime", "query", "default", "inode/directory")
        if usual.endswith(".desktop"):
            return {"desktopId": usual[: -len(".desktop")]}
    return find_entry(OTHER_NAMES.get(query, query)) or find_entry(query)


def find_entry(query):
    dirs = [os.path.expanduser("~/.local/share/applications"), "/usr/local/share/applications", "/usr/share/applications",
            "/var/lib/flatpak/exports/share/applications", "/var/lib/snapd/desktop/applications"]
    hits = []
    for folder in dirs:
        for entry in os.listdir(folder) if os.path.isdir(folder) else []:
            if not entry.endswith(".desktop"):
                continue
            try:
                with open(os.path.join(folder, entry), encoding="utf-8", errors="ignore") as fh:
                    lines = fh.read().splitlines()
            except OSError:
                continue
            label = next((l[5:] for l in lines if l.startswith("Name=")), "")
            if query and (query in label.lower() or query in entry.lower()) and "NoDisplay=true" not in lines:
                hits.append((len(label), entry[: -len(".desktop")]))
    return {"desktopId": min(hits)[1]} if hits else None


BROWSER_PROGRAMS = {"chrome", "chromium", "chromium-browser", "msedge", "firefox", "firefox-esr", "brave", "opera", "vivaldi-bin"}
# These run anybody's program, so what they are themselves says nothing.
HOST_PROGRAMS = ("python", "perl", "ruby", "java", "node", "electron", "bash", "dash", "sh", "wine", "gjs", "mono", "dotnet", "xterm")


class Large(Exception):
    pass


def program_of(pid):
    """(program name, "system" when only root can change its file). Anything else has no maker we can trust."""
    try:
        path = os.readlink("/proc/%d/exe" % pid)
        part, safe = path, True
        while True:
            info = os.stat(part)
            if info.st_uid != 0 or info.st_mode & 0o022 and not info.st_mode & 0o1000:
                safe = False
            if part == "/":
                break
            part = os.path.dirname(part)
        name = os.path.basename(path)
        return name, "system" if safe and not name.startswith(HOST_PROGRAMS) else ""
    except (OSError, ValueError):
        return "", ""


def address_of(node):
    try:
        return (node.get_document_attributes() or {}).get("DocURL") or node.get_document_attribute_value("URI") or ""
    except Exception:  # noqa: BLE001 - not a document
        return ""


def look_at_fields():
    """The window in front, its program, and its fields with the page and frame they are in. None without such a window."""
    if WAYLAND or Atspi is None:
        raise RuntimeError("Not available here")
    front = next((w for w in x_windows() if w["active"]), None)
    if front is None or front["pid"] in OWN_PIDS or not front["pid"]:
        return None
    window = None
    for app, win, _states in frames():
        if app.get_process_id() == front["pid"] and win.get_name() == front["title"]:
            window = win
    program, maker = program_of(front["pid"])
    browser = maker == "system" and program in BROWSER_PROGRAMS
    here = {"window": front["id"], "app": program, "name": front["app"], "publisher": maker, "browser": browser, "fields": [], "tops": []}
    if window is None:
        return here
    start, visited = time.monotonic(), 0
    # (node, place in the tree, address of the page, address of the frame, whether that is not certain)
    queue = [(window, "", "", "", False)]
    while queue:
        node, place, top, frame, unclear = queue.pop(0)
        visited += 1
        if visited > 8000 or time.monotonic() - start > 2.5:
            raise Large("The window is too large to look through")
        try:
            states = node.get_state_set()
            if place and not states.contains(Atspi.StateType.SHOWING):
                continue
            raw = node.get_role_name()
            if browser and raw == "document web":
                address = address_of(node)
                if not top:
                    top = frame = address or "unknown:"
                    here["tops"].append(top)
                elif "firefox" in program:
                    unclear = True  # not known for certain what Firefox tells here
                elif address:
                    frame = address
                else:
                    unclear = True
            if raw in ("password text", "entry") and (top or not browser) and states.contains(Atspi.StateType.SENSITIVE):
                here["fields"].append({
                    "node": node, "ref": place, "name": (node.get_name() or node.get_description() or "")[:120], "kind": "password" if raw == "password text" else "text",
                    "empty": not text_value(node, 1), "focused": states.contains(Atspi.StateType.FOCUSED), "bounds": rect(node),
                    "where": (top, frame, unclear),
                })
            for i in range(min(node.get_child_count(), 400)):
                child = node.get_child_at_index(i)
                if child is not None:
                    queue.append((child, "%s.%d" % (place, i), top, frame, unclear))
        except Large:
            raise
        except Exception:  # noqa: BLE001 - widgets disappear while we look
            continue
    return here


def identify_here():
    here = look_at_fields()
    if here is None:
        return None
    fields = here["fields"]
    # One page at a time: the one with the cursor, else the one that asks for a password.
    secret = next((f for f in fields if f["kind"] == "password"), None)
    lead = next((f for f in fields if f["focused"]), None) or secret or (fields[0] if fields else None)
    if lead and secret and not any(f["kind"] == "password" and f["where"] == lead["where"] for f in fields):
        lead = secret
    top, frame, unclear = lead["where"] if lead else ((here["tops"] or [""])[0], (here["tops"] or [""])[0], False)
    here.update(top=top, frame=frame, disagree=unclear, fields=[f for f in fields if lead and f["where"] == lead["where"]])
    return here


def identify(cmd):
    here = identify_here()
    if here is None:
        return None
    app = {"name": here["name"], "id": here["app"], "browser": here["browser"]}
    if here["publisher"]:
        app["publisher"] = here["publisher"]
    result = {"app": app, "fields": [{k: f[k] for k in ("ref", "kind", "name", "empty", "focused", "bounds")} for f in here["fields"][:60]]}
    if here["browser"]:
        result["page"] = {"top": here["top"], "frame": here["frame"]}
    if here["disagree"]:
        result["disagree"] = True
    return result


def password_focused():
    """Whether what is typed now would go to a password field, also where nobody tells which program is in front."""
    start, visited = time.monotonic(), 0
    queue = [win for _app, win, states in frames() if states.contains(Atspi.StateType.ACTIVE)]
    while queue and visited < 8000 and time.monotonic() - start < 2.5:
        node = queue.pop(0)
        visited += 1
        try:
            states = node.get_state_set()
            if states.contains(Atspi.StateType.FOCUSED) and node.get_role_name() == "password text":
                return True
            if visited > 1 and not states.contains(Atspi.StateType.SHOWING):
                continue
            queue += [c for c in (node.get_child_at_index(i) for i in range(min(node.get_child_count(), 400))) if c]
        except Exception:  # noqa: BLE001 - widgets disappear while we look
            continue
    return False


def look_afresh(node):
    """What is remembered about it may be old. Before at-spi2 2.50 only everything below it can be forgotten too."""
    getattr(node, "clear_cache_single", node.clear_cache)()


# Without this xdotool leaves out letters such as "ä" and does not say so.
UTF8 = {**os.environ, "LC_ALL": "C.UTF-8"}


def type_key(*args, text=None):
    # Text goes in through the input of the program: its arguments can be read by every other program.
    return subprocess.run(["xdotool", *args], input=text, encoding="utf-8", capture_output=True, timeout=3, env=UTF8).returncode == 0


def length_of(node):
    try:
        return Atspi.Text.get_character_count(node)
    except Exception:  # noqa: BLE001 - does not tell
        return 0


def arrives(node, count):
    """Whether the field gets this long, in the time a slow browser needs."""
    end = time.monotonic() + 0.5
    while length_of(node) < count:
        if time.monotonic() > end:
            return False
        time.sleep(0.02)
    return True


def fill_secret(cmd):
    """Types without the clipboard, and stops at the first character that would go somewhere else."""
    stopped = {"typed": "stopped"}
    try:
        text, want, kind = cmd.get("text") or "", cmd.get("expect") or {}, "password" if cmd.get("password") else "text"
        if not text or any(ord(ch) < 32 or ord(ch) == 127 for ch in text):
            return stopped

        def right(here):
            return (here is not None and not here["disagree"] and here["app"] == want.get("app") and here["publisher"] == (want.get("publisher") or "")
                    and here["browser"] == bool(want.get("top")) and (not here["browser"] or (here["top"], here["frame"]) == (want.get("top"), want.get("frame"))))

        here = identify_here()
        field = next((f for f in here["fields"] if f["ref"] == cmd.get("ref")), None) if right(here) else None
        if field is None or field["kind"] != kind:
            return stopped
        node, window = field["node"], str(int(here["window"], 16))

        # Boxes for one digit each move the cursor themselves; then any field of this page will do.
        places = [f["node"] for f in here["fields"]] if cmd.get("moves") else [node]

        def has_cursor(one):
            look_afresh(one)
            return one.get_state_set().contains(Atspi.StateType.FOCUSED) and (one.get_role_name() == "password text") == (kind == "password")

        def still(nodes=places):
            return run("xdotool", "getactivewindow") == window and any(has_cursor(n) for n in nodes)

        if not still([node]):
            node.grab_focus()
            end = time.monotonic() + 0.8
            while not still([node]):
                if time.monotonic() > end:
                    return stopped
                time.sleep(0.02)
        if not field["empty"]:
            type_key("key", "--clearmodifiers", "ctrl+a")

        def put(ch):
            return still() and type_key("type", "--clearmodifiers", "--delay", "12" if ch.isascii() else "40", "--file", "-", text=ch)

        # A letter that is not on the keyboard gets a key for a moment. A browser that looks too late misses it.
        for i, ch in enumerate(text):
            counts = not ch.isascii() and i > 0 and not cmd.get("moves") and arrives(node, i)
            if not put(ch):
                return stopped
            for _again in range(3):
                if not counts or arrives(node, i + 1):
                    break
                if not put(ch):
                    return stopped
            if cmd.get("moves"):
                time.sleep(0.06)
        # Never send a part of it: a wrong password counts as a try. A field that tells no length has to be believed.
        if not cmd.get("moves") and not arrives(node, len(text)) and length_of(node) > 0:
            return stopped
        if cmd.get("enter"):
            time.sleep(0.03)
            after = identify_here()
            if not right(after) or after["window"] != here["window"] or not still():
                return stopped
            type_key("key", "--clearmodifiers", "Return")
        return {"typed": "all"}
    except Exception:  # noqa: BLE001 - an error may repeat what was typed
        raise RuntimeError("The field could not be filled in") from None


OPS = {
    "ping": lambda c: "pong", "inspect": inspect, "fingerprint": lambda c: fingerprint(), "windows": lambda c: all_windows(),
    "apps": lambda c: running_apps(), "awake": lambda c: keeps_awake(), "find_window": find_window, "find_app": find_app,
    "identify": identify, "fill_secret": fill_secret, "screen_size": lambda c: screen_size(), "password_focused": lambda c: password_focused(),
    "permissions": lambda c: {"accessibility": Atspi is not None, "screen": True, "detail": ATSPI_ERROR},
}


def main():
    print(json.dumps({"ready": True}), flush=True)
    if Atspi is not None:
        turn_on()
    for line in sys.stdin:
        reply = {"id": ""}
        try:
            try:
                cmd = json.loads(line)
            except ValueError:
                raise ValueError("Unreadable command") from None
            reply["id"] = cmd.get("id", "")
            handler = OPS.get(cmd.get("op"))
            if handler is None:
                raise ValueError("Unknown op: %s" % cmd.get("op"))
            reply.update(ok=True, data=handler(cmd))
        except Exception as exc:  # noqa: BLE001 - the worker must survive every command
            reply.update(ok=False, error=str(exc))
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main()
