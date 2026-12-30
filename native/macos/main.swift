// chute-mac-helper: persistent Accessibility + CGEvent + ScreenCaptureKit worker for Chute.
// Protocol: one JSON object per line on stdin {id, op, ...}; one per line on stdout {id, ok, data|error}.
// All coordinates are global Quartz points (top-left origin), the space AX, CGEvent and Electron's `screen` share.
import AppKit
import ApplicationServices
import Carbon.HIToolbox
import CoreGraphics
import Foundation
import IOKit.pwr_mgt
import ScreenCaptureKit
import Security

struct HelperError: Error { let message: String }
typealias JSON = [String: Any]

// MARK: - Output

let outLock = NSLock()
func emit(_ obj: JSON) {
    guard var data = try? JSONSerialization.data(withJSONObject: obj) else { return }
    data.append(0x0A)
    outLock.lock()
    FileHandle.standardOutput.write(data)
    outLock.unlock()
}

// MARK: - Arguments

/// Processes that belong to Chute itself (Electron main + helpers); never a target, never captured.
var ownPids = Set<pid_t>([getpid(), getppid()])

func num(_ c: JSON, _ k: String) -> Double? { (c[k] as? NSNumber)?.doubleValue }
func str(_ c: JSON, _ k: String) -> String { (c[k] as? String) ?? "" }

func point(_ c: JSON, _ xk: String = "x", _ yk: String = "y") throws -> CGPoint {
    guard let x = num(c, xk), let y = num(c, yk), x.isFinite, y.isFinite else { throw HelperError(message: "Missing coordinates") }
    let p = CGPoint(x: x, y: y)
    var count: UInt32 = 0
    var ids = [CGDirectDisplayID](repeating: 0, count: 16)
    CGGetActiveDisplayList(16, &ids, &count)
    let screens = ids.prefix(Int(count)).map(CGDisplayBounds)
    // The window server silently clamps off-screen points to an edge (usually onto the Dock). Refuse instead.
    guard screens.isEmpty || screens.contains(where: { $0.insetBy(dx: -1, dy: -1).contains(p) }) else {
        throw HelperError(message: "Point (\(Int(x)), \(Int(y))) is outside every display")
    }
    return p
}

func requireAccessibility() throws {
    guard AXIsProcessTrusted() else {
        throw HelperError(message: "Accessibility permission is missing. Enable Chute in System Settings > Privacy & Security > Accessibility.")
    }
}

// MARK: - Windows

struct WindowInfo {
    let pid: pid_t
    let app: String
    let title: String
    let bounds: CGRect
}

func onScreenWindows() -> [WindowInfo] {
    guard let raw = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [JSON] else { return [] }
    return raw.compactMap { w in
        guard (w[kCGWindowLayer as String] as? Int) == 0,
            let pid = w[kCGWindowOwnerPID as String] as? pid_t, !ownPids.contains(pid),
            let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b),
            r.width > 60, r.height > 40, ((w[kCGWindowAlpha as String] as? Double) ?? 1) > 0.05
        else { return nil }
        return WindowInfo(pid: pid, app: (w[kCGWindowOwnerName as String] as? String) ?? "", title: (w[kCGWindowName as String] as? String) ?? "", bounds: r)
    }
}

/// Everything on screen but Chute, front first, on every layer: menus and pop-ups too. Used to black out hidden apps.
func allWindowsJSON() throws -> [JSON] {
    guard let raw = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [JSON] else {
        throw HelperError(message: "The window list is not available")
    }
    return raw.compactMap { w in
        guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, !ownPids.contains(pid),
            let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b)
        else { return nil }
        let alpha = (w[kCGWindowAlpha as String] as? Double) ?? 1
        guard alpha > 0 else { return nil }
        let solid = alpha >= 1 && (w[kCGWindowLayer as String] as? Int) == 0
        return [
            "app": (w[kCGWindowOwnerName as String] as? String) ?? "", "title": (w[kCGWindowName as String] as? String) ?? "",
            "bounds": rectJSON(r), "solid": solid,
        ]
    }
}

func frontPid() -> pid_t? {
    guard let app = NSWorkspace.shared.frontmostApplication else { return nil }
    return app.processIdentifier
}

/// The app the user is working in: the frontmost one, or the one right behind Chute.
func targetApp() -> (app: NSRunningApplication, isForeground: Bool, window: WindowInfo?)? {
    let wins = onScreenWindows()
    if let pid = frontPid(), !ownPids.contains(pid), let app = NSRunningApplication(processIdentifier: pid) {
        return (app, true, wins.first { $0.pid == pid })
    }
    guard let w = wins.first, let app = NSRunningApplication(processIdentifier: w.pid) else { return nil }
    return (app, false, w)
}

func rectJSON(_ r: CGRect) -> JSON {
    ["x": Int(r.minX.rounded()), "y": Int(r.minY.rounded()), "width": Int(r.width.rounded()), "height": Int(r.height.rounded())]
}

// MARK: - Accessibility

let attrNames = [
    kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXPositionAttribute,
    kAXSizeAttribute, kAXEnabledAttribute, kAXFocusedAttribute, kAXChildrenAttribute, "AXPlaceholderValue",
    kAXValueAttribute, "AXVisibleChildren", kAXHelpAttribute, "AXURL",
] as [String]

struct AXInfo {
    var role = "", subrole = "", title = "", label = "", placeholder = "", value = "", help = "", url = ""
    var frame: CGRect?
    var enabled = true, focused = false
    var children: [AXUIElement] = []
}

/// Reads every attribute in one round trip instead of one per attribute.
func read(_ el: AXUIElement) -> AXInfo? {
    var out: CFArray?
    guard AXUIElementCopyMultipleAttributeValues(el, attrNames as CFArray, AXCopyMultipleAttributeOptions(), &out) == .success,
        let v = out as? [AnyObject], v.count == attrNames.count
    else { return nil }
    func s(_ i: Int) -> String { (v[i] as? String) ?? "" }
    var info = AXInfo()
    info.role = s(0); info.subrole = s(1); info.title = s(2); info.label = s(3); info.placeholder = s(9)
    if info.subrole != "AXSecureTextField" { info.value = (v[10] as? String) ?? (v[10] as? NSNumber)?.stringValue ?? "" }
    info.help = s(12)
    info.url = (v[13] as? URL)?.absoluteString ?? s(13)
    var p = CGPoint.zero, z = CGSize.zero
    if CFGetTypeID(v[4]) == AXValueGetTypeID(), CFGetTypeID(v[5]) == AXValueGetTypeID(),
        AXValueGetValue(v[4] as! AXValue, .cgPoint, &p), AXValueGetValue(v[5] as! AXValue, .cgSize, &z)
    {
        info.frame = CGRect(origin: p, size: z)
    }
    info.enabled = (v[6] as? Bool) ?? true
    info.focused = (v[7] as? Bool) ?? false
    // Tables and lists can hold thousands of rows; only the visible ones matter.
    if let vis = v[11] as? [AXUIElement], !vis.isEmpty { info.children = vis }
    else if let kids = v[8] as? [AXUIElement] { info.children = kids }
    return info
}

func attr(_ el: AXUIElement, _ name: String) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success ? v : nil
}
func element(_ el: AXUIElement, _ name: String) -> AXUIElement? {
    guard let v = attr(el, name), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
    return (v as! AXUIElement)
}

/// Role names shared with the Windows (UIA) and Linux (AT-SPI) drivers.
let roleMap: [String: String] = [
    "AXButton": "Button", "AXMenuButton": "Button", "AXDisclosureTriangle": "Button", "AXSwitch": "CheckBox",
    "AXPopUpButton": "ComboBox", "AXComboBox": "ComboBox", "AXLink": "Hyperlink", "AXTextField": "Edit",
    "AXTextArea": "Edit", "AXSearchField": "Edit", "AXCheckBox": "CheckBox", "AXRadioButton": "RadioButton",
    "AXTab": "TabItem", "AXMenuItem": "MenuItem", "AXMenuBarItem": "MenuItem", "AXSlider": "Slider",
    "AXIncrementor": "Spinner", "AXRow": "ListItem", "AXCell": "DataItem", "AXImage": "Image",
    "AXStaticText": "Text", "AXHeading": "Header", "AXColorWell": "Button",
]
let interactive: Set<String> = ["Button", "ComboBox", "Hyperlink", "Edit", "CheckBox", "RadioButton", "TabItem", "MenuItem", "Slider", "Spinner", "ListItem", "DataItem"]
let windowButtons = ["AXCloseButton": "Close window", "AXMinimizeButton": "Minimize window", "AXZoomButton": "Zoom window", "AXFullScreenButton": "Full screen"]

var wokenPids = Set<pid_t>()
/// Chromium and Electron only build an accessibility tree once a client asks for it.
func wakeAccessibility(_ app: AXUIElement, _ pid: pid_t) {
    guard wokenPids.insert(pid).inserted else { return }
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    // Only Electron knows that one. Browsers show their pages after this one, also when they answer with an error.
    if let id = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier, browserTeams[id] != nil, !ownEngine.contains(id) {
        AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
    }
}

struct Found { var node: JSON; var rank: Int; var order: Int }

func firstText(under el: AXUIElement, depth: Int = 0) -> String {
    guard depth < 3, let info = read(el) else { return "" }
    if info.role == "AXStaticText" || info.role == "AXImage" {
        let t = [info.value, info.title, info.label].first { !$0.isEmpty } ?? ""
        if !t.isEmpty { return t }
    }
    for c in info.children.prefix(6) {
        let t = firstText(under: c, depth: depth + 1)
        if !t.isEmpty { return t }
    }
    return ""
}

func focusedWindow(_ app: AXUIElement) -> AXUIElement? {
    element(app, kAXFocusedWindowAttribute) ?? element(app, kAXMainWindowAttribute) ?? (attr(app, kAXWindowsAttribute) as? [AXUIElement])?.first
}

/// The folder that Finder, or a window to open or save, shows, and which of those two windows it is. A title only gives a name, and many folders share one.
func shownFolder(_ win: AXUIElement, title: String, finder: Bool) -> (folder: String, panel: String)? {
    var root = win
    var kind = (attr(win, "AXIdentifier") as? String) ?? ""
    if let sheet = (attr(win, kAXChildrenAttribute) as? [AXUIElement])?.first(where: { (attr($0, kAXRoleAttribute) as? String) == "AXSheet" }) {
        root = sheet
        kind = (attr(sheet, "AXIdentifier") as? String) ?? ""
    }
    let panel = ["save-panel": "Save", "open-panel": "Open"][kind] ?? ""
    guard finder || !panel.isEmpty else { return nil }
    var name = panel.isEmpty ? title : "", parents: [String] = []
    var queue = [root], head = 0
    let start = CFAbsoluteTimeGetCurrent()
    while head < queue.count, head < 1500, CFAbsoluteTimeGetCurrent() - start < 0.2 {
        let el = queue[head]
        head += 1
        guard let info = read(el) else { continue }
        if !panel.isEmpty, info.role == "AXPopUpButton", (attr(el, "AXIdentifier") as? String) == "where popup" { name = info.value }
        // Finder names a file by number; the system knows where it is.
        if info.url.hasPrefix("file:"), let file = (NSURL(string: info.url)?.filePathURL)?.standardizedFileURL {
            let parent = file.deletingLastPathComponent().path
            if !parents.contains(parent) { parents.append(parent) }
        }
        queue += info.children.prefix(200)
    }
    // Columns and unfolded folders show more than one. The name belongs to the one that is open.
    let named = parents.filter { ($0 as NSString).lastPathComponent == name }
    let path = named.count == 1 ? named[0] : parents.count == 1 ? parents[0] : ""
    return (path.isEmpty && !panel.isEmpty ? name : path, panel)
}

func inspect(_ c: JSON) throws -> JSON {
    let budget = (num(c, "budgetMs") ?? 350) / 1000
    let limit = Int(num(c, "limit") ?? 90)
    guard let target = targetApp() else {
        return ["windowTitle": "Desktop", "processName": "Finder", "isForeground": true, "nodes": [], "openWindows": []]
    }
    let pid = target.app.processIdentifier
    var out: JSON = [
        "windowTitle": target.window?.title ?? "", "processName": target.app.localizedName ?? "App",
        "isForeground": target.isForeground, "nodes": [], "trusted": AXIsProcessTrusted(),
        "openWindows": openWindowsJSON(),
    ]
    if let b = target.window?.bounds { out["windowBounds"] = rectJSON(b) }
    guard AXIsProcessTrusted() else { return out }

    let start = CFAbsoluteTimeGetCurrent()
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.25)
    wakeAccessibility(app, pid)

    var queue: [(el: AXUIElement, depth: Int)] = []
    var clip: CGRect?
    if let win = focusedWindow(app), let info = read(win) {
        if !info.title.isEmpty { out["windowTitle"] = info.title }
        if let f = info.frame { out["windowBounds"] = rectJSON(f); clip = f }
        if let shown = shownFolder(win, title: info.title, finder: target.app.bundleIdentifier == "com.apple.finder") {
            out["folder"] = shown.folder
            // As on other systems, where this is a window of its own.
            if !shown.panel.isEmpty { out["windowTitle"] = shown.panel }
        }
        queue.append((win, 0))
        // A file or template chooser can be a separate window or a sheet of this one; both end up in the walk.
    }
    // Open menus live outside the window tree.
    if let bar = element(app, kAXMenuBarAttribute), let items = attr(bar, kAXChildrenAttribute) as? [AXUIElement] {
        for item in items where (attr(item, kAXSelectedAttribute) as? Bool) == true { queue.insert((item, 1), at: 0); clip = nil }
    }

    var found: [Found] = []
    var visited = 0, head = 0, truncated = false
    var seen = Set<AXUIElement>()
    while head < queue.count {
        if visited >= 2500 || found.count >= limit * 3 || CFAbsoluteTimeGetCurrent() - start > budget { truncated = true; break }
        let (el, depth) = queue[head]; head += 1
        guard seen.insert(el).inserted else { continue }
        visited += 1
        guard let info = read(el) else { continue }
        if info.role == "AXWebArea", out["activeUrl"] == nil, !info.url.isEmpty { out["activeUrl"] = info.url }
        if depth > 0, let f = info.frame, f.width > 4, f.height > 4, clip.map({ $0.intersects(f) }) ?? true {
            let role = roleMap[info.role] ?? ""
            var name = [info.title, info.label, info.placeholder].first { !$0.isEmpty } ?? ""
            if name.isEmpty, let known = windowButtons[info.subrole] { name = known }
            if name.isEmpty, role == "Text" || role == "Header" { name = info.value }
            if name.isEmpty, role == "Edit" { name = info.help.isEmpty ? "Text field" : info.help }
            if name.isEmpty, role == "ListItem" || role == "DataItem" || role == "Hyperlink" || role == "Button" { name = firstText(under: el) }
            if name.isEmpty { name = info.help }
            if !role.isEmpty, !name.isEmpty, role != "Image" || !info.label.isEmpty {
                let canAct = interactive.contains(role)
                var node: JSON = ["role": role, "name": String(name.prefix(120)), "bounds": rectJSON(f), "enabled": info.enabled, "focused": info.focused]
                if role == "Edit" || role == "ComboBox" || role == "Slider", !info.value.isEmpty {
                    node["value"] = String(info.value.prefix(80))
                }
                if role == "CheckBox" || role == "RadioButton" { node["checked"] = info.value == "1" }
                found.append(Found(node: node, rank: info.focused ? 0 : (canAct && info.enabled ? 1 : 2), order: found.count))
            }
        }
        if depth < 40 { for child in info.children.prefix(200) { queue.append((child, depth + 1)) } }
    }
    // Actionable controls first, in reading order, so the cut never drops a button for a label.
    let top = found.sorted { ($0.rank, $0.order) < ($1.rank, $1.order) }.prefix(limit)
    out["nodes"] = top.enumerated().map { i, f -> JSON in var n = f.node; n["id"] = "ax-\(i)"; return n }
    out["truncated"] = truncated
    return out
}

func openWindowsJSON() -> [JSON] {
    var seen = Set<String>()
    return onScreenWindows().compactMap { w -> JSON? in
        guard seen.insert("\(w.pid)|\(w.title)").inserted else { return nil }
        return ["title": w.title.isEmpty ? w.app : w.title, "processName": w.app, "bounds": rectJSON(w.bounds)]
    }.prefix(15).map { $0 }
}

/// A few-millisecond summary used to notice that an action had an effect.
func fingerprint() -> JSON {
    guard let t = targetApp() else { return ["value": "none"] }
    var parts = ["\(t.app.processIdentifier)", "\(onScreenWindows().filter { $0.pid == t.app.processIdentifier }.count)"]
    if AXIsProcessTrusted() {
        let app = AXUIElementCreateApplication(t.app.processIdentifier)
        AXUIElementSetMessagingTimeout(app, 0.1)
        if let win = focusedWindow(app), let info = read(win) {
            parts.append(info.title); parts.append("\(info.frame ?? .zero)"); parts.append("\(info.children.count)")
        }
        if let f = element(app, kAXFocusedUIElementAttribute), let info = read(f) {
            parts += [info.role, info.title, info.label, String(info.value.suffix(80)), "\(info.frame ?? .zero)", "\(info.children.count)"]
        }
    } else if let w = t.window { parts.append(w.title); parts.append("\(w.bounds)") }
    var out: JSON = ["value": parts.joined(separator: "|"), "processName": t.app.localizedName ?? "", "isForeground": t.isForeground]
    if let b = t.window?.bounds { out["windowBounds"] = rectJSON(b) }
    return out
}

// MARK: - Input

let source: CGEventSource? = {
    let s = CGEventSource(stateID: .combinedSessionState)
    s?.localEventsSuppressionInterval = 0
    return s
}()

func postMouse(_ type: CGEventType, _ p: CGPoint, _ b: CGMouseButton = .left, clicks: Int64 = 1) throws {
    guard let e = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: p, mouseButton: b) else { throw HelperError(message: "Could not create mouse event") }
    e.setIntegerValueField(.mouseEventClickState, value: clicks)
    e.post(tap: .cghidEventTap)
}

var lastClick: (at: CFAbsoluteTime, p: CGPoint, count: Int64) = (0, .zero, 0)

func click(_ c: JSON) throws {
    try requireAccessibility()
    let p = try point(c)
    let button = str(c, "button")
    try postMouse(.mouseMoved, p)
    usleep(12_000)  // let hover state and hit testing catch up
    if button == "right" {
        try postMouse(.rightMouseDown, p, .right); usleep(20_000); try postMouse(.rightMouseUp, p, .right)
        return
    }
    let now = CFAbsoluteTimeGetCurrent()
    // Two separate clicks on one spot are a double-click to macOS only when the click state says so.
    let continues = now - lastClick.at < NSEvent.doubleClickInterval && hypot(p.x - lastClick.p.x, p.y - lastClick.p.y) < 4
    var state = continues ? min(3, lastClick.count + 1) : 1
    for i in 0..<(button == "double" ? 2 : 1) {
        if i > 0 { usleep(45_000); state = min(3, state + 1) }
        try postMouse(.leftMouseDown, p, clicks: state); usleep(18_000); try postMouse(.leftMouseUp, p, clicks: state)
    }
    lastClick = (CFAbsoluteTimeGetCurrent(), p, state)
}

let namedKeys: [String: Int] = [
    "return": kVK_Return, "escape": kVK_Escape, "tab": kVK_Tab, "space": kVK_Space, "backspace": kVK_Delete,
    "delete": kVK_ForwardDelete, "up": kVK_UpArrow, "down": kVK_DownArrow, "left": kVK_LeftArrow, "right": kVK_RightArrow,
    "home": kVK_Home, "end": kVK_End, "pageup": kVK_PageUp, "pagedown": kVK_PageDown,
    "f1": kVK_F1, "f2": kVK_F2, "f3": kVK_F3, "f4": kVK_F4, "f5": kVK_F5, "f6": kVK_F6, "f7": kVK_F7, "f8": kVK_F8,
    "f9": kVK_F9, "f10": kVK_F10, "f11": kVK_F11, "f12": kVK_F12,
]
let ansiKeys: [Character: Int] = [
    "a": kVK_ANSI_A, "b": kVK_ANSI_B, "c": kVK_ANSI_C, "d": kVK_ANSI_D, "e": kVK_ANSI_E, "f": kVK_ANSI_F, "g": kVK_ANSI_G,
    "h": kVK_ANSI_H, "i": kVK_ANSI_I, "j": kVK_ANSI_J, "k": kVK_ANSI_K, "l": kVK_ANSI_L, "m": kVK_ANSI_M, "n": kVK_ANSI_N,
    "o": kVK_ANSI_O, "p": kVK_ANSI_P, "q": kVK_ANSI_Q, "r": kVK_ANSI_R, "s": kVK_ANSI_S, "t": kVK_ANSI_T, "u": kVK_ANSI_U,
    "v": kVK_ANSI_V, "w": kVK_ANSI_W, "x": kVK_ANSI_X, "y": kVK_ANSI_Y, "z": kVK_ANSI_Z, "0": kVK_ANSI_0, "1": kVK_ANSI_1,
    "2": kVK_ANSI_2, "3": kVK_ANSI_3, "4": kVK_ANSI_4, "5": kVK_ANSI_5, "6": kVK_ANSI_6, "7": kVK_ANSI_7, "8": kVK_ANSI_8,
    "9": kVK_ANSI_9, "-": kVK_ANSI_Minus, "=": kVK_ANSI_Equal, "[": kVK_ANSI_LeftBracket, "]": kVK_ANSI_RightBracket,
    "\\": kVK_ANSI_Backslash, ";": kVK_ANSI_Semicolon, "'": kVK_ANSI_Quote, ",": kVK_ANSI_Comma, ".": kVK_ANSI_Period,
    "/": kVK_ANSI_Slash, "`": kVK_ANSI_Grave,
]

/// Finds the key that types `ch` on the current layout, so cmd+a works on AZERTY and QWERTZ too.
func layoutKey(_ ch: Character) -> (code: CGKeyCode, shift: Bool)? {
    guard let src = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
        let ptr = TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData)
    else { return nil }
    let data = Unmanaged<CFData>.fromOpaque(ptr).takeUnretainedValue() as Data
    return data.withUnsafeBytes { raw -> (CGKeyCode, Bool)? in
        guard let layout = raw.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return nil }
        for shift in [false, true] {
            for code in UInt16(0)..<UInt16(51) {
                var dead: UInt32 = 0, len = 0
                var chars = [UniChar](repeating: 0, count: 4)
                UCKeyTranslate(layout, code, UInt16(kUCKeyActionDown), shift ? UInt32(shiftKey >> 8) : 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask), &dead, 4, &len, &chars)
                if len == 1, String(utf16CodeUnits: chars, count: len) == String(ch) { return (code, shift) }
            }
        }
        return nil
    }
}

func keyCode(_ name: String) throws -> (code: CGKeyCode, shift: Bool) {
    if let k = namedKeys[name] { return (CGKeyCode(k), false) }
    if name.count == 1, let ch = name.first {
        if let k = layoutKey(ch) { return k }
        if let k = ansiKeys[ch] { return (CGKeyCode(k), false) }
    }
    throw HelperError(message: "Unsupported key \"\(name)\"")
}

let modifierTable: [(name: String, code: Int, flag: CGEventFlags)] = [
    ("meta", kVK_Command, .maskCommand), ("ctrl", kVK_Control, .maskControl), ("alt", kVK_Option, .maskAlternate), ("shift", kVK_Shift, .maskShift),
]

func postKey(_ code: CGKeyCode, down: Bool, flags: CGEventFlags) throws {
    guard let e = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else { throw HelperError(message: "Could not create key event") }
    e.flags = flags
    e.post(tap: .cghidEventTap)
}

func pressKeys(_ mods: [String], _ key: String, holdMs: Double = 0) throws {
    try requireAccessibility()
    let target = key.isEmpty ? nil : try keyCode(key)
    var used = modifierTable.filter { mods.contains($0.name) }
    if let t = target, t.shift, !mods.contains("shift") { used.append(modifierTable[3]) }
    var flags: CGEventFlags = []
    for m in used { flags.insert(m.flag); try postKey(CGKeyCode(m.code), down: true, flags: flags); usleep(4_000) }
    if let t = target {
        try postKey(t.code, down: true, flags: flags)
        usleep(useconds_t(max(12, min(2500, holdMs)) * 1000))
        try postKey(t.code, down: false, flags: flags)
    }
    for m in used.reversed() { usleep(4_000); flags.remove(m.flag); try postKey(CGKeyCode(m.code), down: false, flags: flags) }
}

func typeText(_ c: JSON) throws {
    try requireAccessibility()
    if let pid = frontPid(), let now = element(AXUIElementCreateApplication(pid), kAXFocusedUIElementAttribute), (attr(now, kAXSubroleAttribute) as? String) == "AXSecureTextField" {
        throw HelperError(message: "This is a password field. Never type a password: use sign_in")
    }
    let text = str(c, "text").replacingOccurrences(of: "\r\n", with: "\n")
    if text.count > 60 || text.contains("\n") {
        // Paste long text, then put the user's clipboard back (every representation, not only plain text).
        let pb = NSPasteboard.general
        let saved: [NSPasteboardItem] = (pb.pasteboardItems ?? []).map { old in
            let copy = NSPasteboardItem()
            for t in old.types { if let d = old.data(forType: t) { copy.setData(d, forType: t) } }
            return copy
        }
        pb.clearContents()
        pb.setString(text, forType: .string)
        pb.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.TransientType"))
        let mine = pb.changeCount
        try pressKeys(["meta"], "v")
        usleep(180_000)
        if pb.changeCount == mine { pb.clearContents(); if !saved.isEmpty { pb.writeObjects(saved) } }
    } else {
        for ch in text {
            let units = Array(String(ch).utf16)
            for down in [true, false] {
                guard let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down) else { throw HelperError(message: "Could not create key event") }
                e.flags = []
                e.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
                e.post(tap: .cghidEventTap)
            }
            usleep(3_000)
        }
    }
    if (c["pressEnter"] as? Bool) == true { usleep(25_000); try pressKeys([], "return") }
}

/// Clipboard managers that follow nspasteboard.org skip it. Returns what to clear it with.
func copySecret(_ text: String) -> Int {
    let pb = NSPasteboard.general
    pb.clearContents()
    pb.setString(text, forType: .string)
    pb.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType"))
    return pb.changeCount
}

func scroll(_ c: JSON) throws {
    try requireAccessibility()
    if c["x"] != nil { try postMouse(.mouseMoved, try point(c)); usleep(10_000) }
    var left = -(num(c, "deltaY") ?? 0)
    // Several small wheel events; one huge delta is ignored by many apps.
    while abs(left) >= 1 {
        let step = max(-120, min(120, left))
        CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 1, wheel1: Int32(step), wheel2: 0, wheel3: 0)?.post(tap: .cghidEventTap)
        left -= step
        usleep(8_000)
    }
}

func drag(_ c: JSON) throws {
    try requireAccessibility()
    let a = try point(c, "fromX", "fromY"), b = try point(c, "toX", "toY")
    let ms = max(120, min(1500, num(c, "durationMs") ?? 240))
    let steps = max(8, Int(ms / 12))
    try postMouse(.mouseMoved, a); usleep(15_000)
    try postMouse(.leftMouseDown, a); usleep(40_000)
    for i in 1...steps {
        let t = Double(i) / Double(steps)
        try postMouse(.leftMouseDragged, CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t))
        usleep(useconds_t(ms / Double(steps) * 1000))
    }
    usleep(40_000)
    try postMouse(.leftMouseUp, b)
}

/// Where the button was last held, while it is down.
var held: CGPoint?

/// One part of a drag that somebody makes live.
func pointer(_ c: JSON) throws {
    try requireAccessibility()
    switch str(c, "phase") {
    case "down":
        let p = try point(c)
        letGo()
        try postMouse(.mouseMoved, p); usleep(8_000)
        try postMouse(.leftMouseDown, p); held = p
    case "move":
        let p = try point(c)
        try postMouse(held == nil ? .mouseMoved : .leftMouseDragged, p)
        if held != nil { held = p }
    default:
        if held != nil, let p = try? point(c) { try? postMouse(.leftMouseDragged, p); held = p }
        letGo()
    }
}

/// A button that stays down makes the computer unusable, so this is also done when Chute is gone.
func letGo() {
    guard let p = held else { return }
    held = nil
    try? postMouse(.leftMouseUp, p)
}

// MARK: - Signing in

/// The makers' team numbers, as in their Developer ID signatures.
let browserTeams = [
    "com.google.Chrome": "EQHXZ8M8AV", "com.microsoft.edgemac": "UBF8T346G9", "org.mozilla.firefox": "43AQ936H96",
    "com.brave.Browser": "KL8N8XSYF4", "com.operasoftware.Opera": "A2P9LX4JPN",
    "com.operasoftware.OperaGX": "A2P9LX4JPN", "com.vivaldi.Vivaldi": "4XF3XNRN6Y", "com.apple.Safari": "Apple",
]
/// Not made from Chromium: these always show their pages.
let ownEngine: Set<String> = ["org.mozilla.firefox", "com.apple.Safari"]

/// The identifier and maker in a valid signature; both empty without one.
func signature(of pid: pid_t) -> (id: String, maker: String) {
    var code: SecCode?
    guard SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: pid] as CFDictionary, [], &code) == errSecSuccess, let code,
        SecCodeCheckValidity(code, [], nil) == errSecSuccess
    else { return ("", "") }
    var still: SecStaticCode?
    var raw: CFDictionary?
    guard SecCodeCopyStaticCode(code, [], &still) == errSecSuccess, let still,
        SecCodeCopySigningInformation(still, SecCSFlags(rawValue: kSecCSSigningInformation), &raw) == errSecSuccess, let info = raw as? [String: Any],
        let id = info[kSecCodeInfoIdentifier as String] as? String
    else { return ("", "") }
    var apple: SecRequirement?
    if SecRequirementCreateWithString("anchor apple" as CFString, [], &apple) == errSecSuccess, let apple, SecCodeCheckValidity(code, [], apple) == errSecSuccess { return (id, "Apple") }
    // Without this, a certificate somebody made at home could name any team.
    var known: SecRequirement?
    guard SecRequirementCreateWithString("anchor apple generic" as CFString, [], &known) == errSecSuccess, let known, SecCodeCheckValidity(code, [], known) == errSecSuccess,
        let team = info[kSecCodeInfoTeamIdentifier as String] as? String
    else { return (id, "") }
    return (id, team)
}

struct SecretField {
    let el: AXUIElement
    let ref: String, name: String, top: String, frame: String
    let unclear: Bool, password: Bool, empty: Bool, focused: Bool
    let bounds: CGRect
}
struct Place {
    var pid: pid_t = 0
    var name = "", id = "", maker = "", top = "", frame = ""
    var browser = false, disagree = false
    var fields: [SecretField] = []
}

/// Which program and page is in front, from the system only. Nil when Chute itself or nothing is in front.
func placeInFront() throws -> Place? {
    try requireAccessibility()
    guard let pid = frontPid(), !ownPids.contains(pid), let running = NSRunningApplication(processIdentifier: pid) else { return nil }
    var place = Place()
    place.pid = pid
    place.name = running.localizedName ?? "App"
    (place.id, place.maker) = signature(of: pid)
    if place.id.isEmpty { place.id = running.bundleIdentifier ?? "" }
    place.browser = !place.maker.isEmpty && browserTeams[place.id] == place.maker
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.5)
    wakeAccessibility(app, pid)
    guard let window = focusedWindow(app) else { return place }
    var queue: [(el: AXUIElement, ref: String, top: String, frame: String, unclear: Bool, depth: Int)] = [(window, "", "", "", false, 0)]
    var head = 0
    var all: [SecretField] = []
    var tops: [String] = []
    // Opera lists its page in two places; a password field seen twice would look like a form for a new password.
    var seen = Set<AXUIElement>()
    let start = CFAbsoluteTimeGetCurrent()
    while head < queue.count {
        // Half a page is no answer: the part that was not read could say something else.
        if head > 8000 || CFAbsoluteTimeGetCurrent() - start > 2.5 { throw HelperError(message: "The window is too large to look through") }
        var at = queue[head]
        head += 1
        guard seen.insert(at.el).inserted, let info = read(at.el) else { continue }
        if place.browser, info.role == "AXWebArea" {
            if at.top.isEmpty {
                at.top = info.url.isEmpty ? "unknown:" : info.url
                at.frame = at.top
                tops.append(at.top)
            } else if place.id == "org.mozilla.firefox" || info.url.isEmpty {
                at.unclear = true
            } else {
                at.frame = info.url
            }
        }
        if ["AXTextField", "AXSearchField", "AXComboBox"].contains(info.role), info.enabled, !place.browser || !at.top.isEmpty, let box = info.frame, box.width > 0, box.height > 0 {
            let password = info.subrole == "AXSecureTextField"
            let length = (attr(at.el, kAXNumberOfCharactersAttribute) as? NSNumber)?.intValue ?? info.value.count
            all.append(SecretField(
                el: at.el, ref: at.ref, name: String(([info.title, info.label, info.placeholder].first { !$0.isEmpty } ?? "").prefix(120)), top: at.top, frame: at.frame,
                unclear: at.unclear, password: password, empty: length == 0, focused: info.focused, bounds: box))
        }
        if at.depth < 60 {
            for (i, child) in info.children.prefix(400).enumerated() { queue.append((child, "\(at.ref).\(i)", at.top, at.frame, at.unclear, at.depth + 1)) }
        }
    }
    // One page at a time: the one with the cursor, else the one that asks for a password.
    let secret = all.first { $0.password }
    var lead = all.first { $0.focused } ?? secret ?? all.first
    if let l = lead, let secret, !all.contains(where: { $0.password && $0.top == l.top && $0.frame == l.frame && $0.unclear == l.unclear }) { lead = secret }
    place.top = lead?.top ?? tops.first ?? ""
    place.frame = lead?.frame ?? place.top
    place.disagree = lead?.unclear ?? false
    if let l = lead { place.fields = all.filter { $0.top == l.top && $0.frame == l.frame && $0.unclear == l.unclear } }
    return place
}

func identify() throws -> JSON? {
    guard let place = try placeInFront() else { return nil }
    var app: JSON = ["name": place.name, "id": place.id, "browser": place.browser]
    if !place.maker.isEmpty { app["publisher"] = place.maker }
    let fields = place.fields.prefix(60).map { f -> JSON in
        ["ref": f.ref, "kind": f.password ? "password" : "text", "name": f.name, "empty": f.empty, "focused": f.focused, "bounds": rectJSON(f.bounds)]
    }
    var out: JSON = ["app": app, "fields": Array(fields)]
    if place.browser { out["page"] = ["top": place.top, "frame": place.frame] }
    if place.disagree { out["disagree"] = true }
    return out
}

/// How much is in a field, also in one that hides it. -1 when it does not tell.
func lengthOf(_ el: AXUIElement) -> Int {
    (attr(el, kAXNumberOfCharactersAttribute) as? NSNumber)?.intValue ?? (attr(el, kAXValueAttribute) as? String)?.utf16.count ?? -1
}

/// Types without the pasteboard, and stops at the first character that would go somewhere else.
func fillSecret(_ c: JSON) throws -> JSON {
    let stopped: JSON = ["typed": "stopped"]
    let text = str(c, "text"), ref = str(c, "ref"), want = (c["expect"] as? JSON) ?? [:]
    let password = (c["password"] as? Bool) == true
    guard !text.isEmpty, !text.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 }) else { return stopped }
    func right(_ p: Place?) -> Place? {
        guard let p, !p.disagree, p.id == str(want, "app"), p.maker == str(want, "publisher"), p.browser == !str(want, "top").isEmpty,
            !p.browser || (p.top == str(want, "top") && p.frame == str(want, "frame"))
        else { return nil }
        return p
    }
    guard let place = right(try placeInFront()), let field = place.fields.first(where: { $0.ref == ref }), field.password == password else { return stopped }
    let app = AXUIElementCreateApplication(place.pid)
    AXUIElementSetMessagingTimeout(app, 0.5)
    // Boxes for one digit each move the cursor themselves; then any field of this page will do.
    let moves = (c["moves"] as? Bool) == true
    let places = moves ? place.fields.map { $0.el } : [field.el]
    func still(_ among: [AXUIElement]) -> Bool {
        guard frontPid() == place.pid, let now = element(app, kAXFocusedUIElementAttribute), among.contains(where: { CFEqual(now, $0) }) else { return false }
        return ((attr(now, kAXSubroleAttribute) as? String) == "AXSecureTextField") == password
    }
    if !still([field.el]) {
        AXUIElementSetAttributeValue(field.el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        let end = CFAbsoluteTimeGetCurrent() + 0.8
        while !still([field.el]) {
            if CFAbsoluteTimeGetCurrent() > end { return stopped }
            usleep(15_000)
        }
    }
    if !field.empty { try pressKeys(["meta"], "a") }
    var tells = !moves, typed = 0
    for ch in text {
        guard still(places) else { return stopped }
        let units = Array(String(ch).utf16)
        for down in [true, false] {
            guard let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down) else { return stopped }
            e.flags = []
            e.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            e.post(tap: .cghidEventTap)
        }
        if moves { usleep(60_000); continue }
        // The page moves the cursor only once it has the character. Without waiting for that, the next ones are on their way already.
        typed += units.count
        usleep(tells ? 8_000 : 25_000)
        let end = CFAbsoluteTimeGetCurrent() + 0.4
        while tells, lengthOf(field.el) != typed {
            guard still(places) else { return stopped }
            if CFAbsoluteTimeGetCurrent() > end { tells = false } else { usleep(4_000) }
        }
    }
    if (c["enter"] as? Bool) == true {
        usleep(30_000)
        guard let after = right(try placeInFront()), after.pid == place.pid, still(places) else { return stopped }
        try pressKeys([], "return")
    }
    return ["typed": "all"]
}

// MARK: - Apps

func findRunning(_ q: String) -> NSRunningApplication? {
    let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && !ownPids.contains($0.processIdentifier) }
    func names(_ a: NSRunningApplication) -> [String] {
        [a.localizedName, a.bundleIdentifier, a.bundleURL?.deletingPathExtension().lastPathComponent].compactMap { $0?.lowercased() }
    }
    return apps.first { names($0).contains(q) } ?? apps.first { names($0).contains { $0.contains(q) } }
}

func launch(_ args: [String]) throws {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    p.arguments = args
    let err = Pipe()
    p.standardError = err
    p.standardOutput = FileHandle.nullDevice
    try p.run()
    p.waitUntilExit()
    if p.terminationStatus != 0 {
        let msg = String(data: err.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        throw HelperError(message: msg.trimmingCharacters(in: .whitespacesAndNewlines))
    }
}

func appAlias(_ name: String) -> String {
    switch name.lowercased() {
    case "chrome": return "Google Chrome"
    case "edge", "msedge": return "Microsoft Edge"
    case "brave": return "Brave Browser"
    case "vscode", "vs code", "code": return "Visual Studio Code"
    case "logic": return "Logic Pro"
    case "file explorer", "explorer", "files": return "Finder"
    default: return name
    }
}

func focusWindow(_ c: JSON) throws -> JSON {
    let wanted = appAlias(str(c, "appName")), title = str(c, "titleContains").lowercased()
    var app = findRunning(wanted.lowercased())
    if app == nil, !title.isEmpty, let w = onScreenWindows().first(where: { $0.title.lowercased().contains(title) }) {
        app = NSRunningApplication(processIdentifier: w.pid)
    }
    if let app {
        if app.isHidden { app.unhide() }
        let ax = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(ax, 0.4)
        if !title.isEmpty, let wins = attr(ax, kAXWindowsAttribute) as? [AXUIElement],
            let w = wins.first(where: { ((attr($0, kAXTitleAttribute) as? String) ?? "").lowercased().contains(title) })
        {
            AXUIElementSetAttributeValue(w, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
            AXUIElementPerformAction(w, kAXRaiseAction as CFString)
        }
        AXUIElementSetAttributeValue(ax, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
        if #available(macOS 14.0, *) { app.activate() } else { app.activate(options: [.activateIgnoringOtherApps]) }
        // `open` reopens a window for apps that run without one and is allowed to activate from the background.
        if let url = app.bundleURL { try? launch(["-a", url.path]) }
    } else {
        try launch(["-a", wanted])
    }
    let deadline = CFAbsoluteTimeGetCurrent() + (app == nil ? 6 : 1.2)
    while CFAbsoluteTimeGetCurrent() < deadline {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.02))
        if let running = findRunning(wanted.lowercased()) ?? app, frontPid() == running.processIdentifier {
            return ["processName": running.localizedName ?? wanted, "launched": app == nil]
        }
    }
    throw HelperError(message: "\"\(wanted)\" did not come to the front")
}

func openURL(_ c: JSON) throws {
    let raw = str(c, "url")
    guard let u = URL(string: raw), let s = u.scheme?.lowercased(), ["http", "https", "mailto"].contains(s) else { throw HelperError(message: "Refused URL \"\(raw.prefix(80))\"") }
    let browser = str(c, "browser")
    if !browser.isEmpty {
        do { try launch(["-a", appAlias(browser), u.absoluteString]); return } catch {}  // not installed: use the default browser
    }
    try launch([u.absoluteString])
}

// MARK: - Capture

@available(macOS 14.0, *)
func captureScreen(_ c: JSON) async throws -> JSON {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    let wanted = (num(c, "displayId")).map { CGDirectDisplayID($0) } ?? CGMainDisplayID()
    guard let display = content.displays.first(where: { $0.displayID == wanted }) ?? content.displays.first else { throw HelperError(message: "No display to capture") }
    let own = content.applications.filter { ownPids.contains($0.processID) }
    let config = SCStreamConfiguration()
    config.width = Int(num(c, "width") ?? Double(display.width))
    config.height = Int(num(c, "height") ?? Double(display.height))
    config.showsCursor = false
    let image = try await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(display: display, excludingApplications: own, exceptingWindows: []), configuration: config)
    let rep = NSBitmapImageRep(cgImage: image)
    guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: (num(c, "quality") ?? 72) / 100]) else { throw HelperError(message: "JPEG encoding failed") }
    return ["base64": jpeg.base64EncodedString(), "width": image.width, "height": image.height, "hash": imageHash(image)]
}

/// 32x20 luma thumbnail: equal strings mean the screen looks the same.
func imageHash(_ image: CGImage) -> String {
    let w = 32, h = 20
    var px = [UInt8](repeating: 0, count: w * h)
    px.withUnsafeMutableBytes { buf in
        let ctx = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
        ctx?.interpolationQuality = .medium
        ctx?.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    }
    return px.map { String($0 >> 4, radix: 16) }.joined()
}

// MARK: - What is going on

func appsJSON() -> [String] {
    NSWorkspace.shared.runningApplications
        .filter { $0.activationPolicy == .regular && !ownPids.contains($0.processIdentifier) }
        .compactMap { $0.localizedName }
}

/// Whether some program keeps the screen on, as a video does; nil when the system does not tell.
func keepsAwake() -> Any? {
    var status: Unmanaged<CFDictionary>?
    guard IOPMCopyAssertionsStatus(&status) == kIOReturnSuccess, let levels = status?.takeRetainedValue() as? [String: Any] else { return nil }
    return ((levels["PreventUserIdleDisplaySleep"] as? NSNumber)?.intValue ?? 0) > 0
}

// MARK: - Dispatch

func handle(_ c: JSON) async throws -> Any? {
    switch str(c, "op") {
    case "ping": return "pong"
    case "configure":
        for p in (c["ownPids"] as? [NSNumber]) ?? [] { ownPids.insert(pid_t(p.int32Value)) }
        return nil
    case "permissions": return ["accessibility": AXIsProcessTrusted(), "screen": CGPreflightScreenCaptureAccess()]
    case "inspect": return try inspect(c)
    case "fingerprint": return fingerprint()
    case "identify": return try identify()
    case "fill_secret":
        do { return try fillSecret(c) } catch { throw HelperError(message: "The field could not be filled in") }
    case "windows": return try allWindowsJSON()
    case "apps": return appsJSON()
    case "awake": return keepsAwake()
    case "move": try requireAccessibility(); try postMouse(.mouseMoved, try point(c)); return nil
    case "click": try click(c); return nil
    case "type": try typeText(c); return nil
    case "hotkey": try pressKeys((c["modifiers"] as? [String]) ?? [], str(c, "key")); return nil
    case "key_hold": try pressKeys((c["modifiers"] as? [String]) ?? [], str(c, "key"), holdMs: num(c, "durationMs") ?? 100); return nil
    case "scroll": try scroll(c); return nil
    case "drag": try drag(c); return nil
    case "pointer": try pointer(c); return nil
    case "clipboard_write": NSPasteboard.general.clearContents(); NSPasteboard.general.setString(str(c, "text"), forType: .string); return nil
    case "clipboard_secret": return copySecret(str(c, "text"))
    case "clipboard_clear":
        if let mark = num(c, "mark"), Int(mark) == NSPasteboard.general.changeCount { NSPasteboard.general.clearContents() }
        return nil
    case "focus_window": return try focusWindow(c)
    case "open_url": try openURL(c); return nil
    case "capture":
        guard #available(macOS 14.0, *) else { throw HelperError(message: "capture needs macOS 14") }
        return try await captureScreen(c)
    default: throw HelperError(message: "Unknown op: \(str(c, "op"))")
    }
}

func respond(_ c: JSON) async {
    let id = (c["id"] as? String) ?? ""
    do {
        var out: JSON = ["id": id, "ok": true]
        if let data = try await handle(c) { out["data"] = data }
        emit(out)
    } catch let e as HelperError {
        emit(["id": id, "ok": false, "error": e.message])
    } catch {
        emit(["id": id, "ok": false, "error": error.localizedDescription])
    }
}

setvbuf(stdout, nil, _IONBF, 0)
_ = NSApplication.shared  // window-server connection for NSWorkspace and ScreenCaptureKit
NSApp.setActivationPolicy(.prohibited)

DispatchQueue.global(qos: .userInteractive).async {
    while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8), let cmd = (try? JSONSerialization.jsonObject(with: data)) as? JSON else { continue }
        if str(cmd, "op") == "capture" {
            // Screenshots run beside the accessibility walk; everything else stays strictly in order.
            Task.detached(priority: .userInitiated) { await respond(cmd) }
        } else {
            DispatchQueue.main.async { Task { @MainActor in await respond(cmd) } }
        }
    }
    letGo()
    exit(0)  // stdin closed: Chute is gone
}
emit(["ready": true])
RunLoop.main.run()
