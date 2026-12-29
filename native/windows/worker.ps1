# Chute Windows helper: UI Automation + SendInput in one warm process.
# Protocol: one JSON object per line on stdin {id, op, ...}; one per line on stdout {id, ok, data|error}.
# Coordinates are physical pixels of the virtual screen. The work is compiled C# (language version 5:
# Windows PowerShell's Add-Type compiler), because interpreting the UIA walk took up to a second.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Windows.Forms, System.Web.Extensions
$refs = @(
  [System.Windows.Automation.AutomationElement].Assembly.Location
  [System.Windows.Automation.ControlType].Assembly.Location
  [System.Windows.Rect].Assembly.Location
  [System.Windows.Forms.Clipboard].Assembly.Location
  [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location
  [System.Linq.Enumerable].Assembly.Location
)
Add-Type -ReferencedAssemblies $refs -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using Obj = System.Collections.Generic.Dictionary<string, object>;

public static class ChuteWorker {
  #region Win32
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public int mouseData; public uint dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [StructLayout(LayoutKind.Sequential)] struct GUITHREADINFO { public int cb; public uint flags; public IntPtr active, focus, capture, menuOwner, moveSize, caret; public RECT caretRect; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("powrprof.dll")] static extern uint CallNtPowerInformation(int level, IntPtr input, int inputSize, out uint output, int outputSize);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScan(char c);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint t, ref GUITHREADINFO i);
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] static extern uint MsgWaitForMultipleObjectsEx(uint n, IntPtr[] handles, uint ms, uint wake, uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr p, uint flags, StringBuilder s, ref uint n);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr p, ref uint n, StringBuilder s);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc p, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct TRUSTFILE { public int cb; public string path; public IntPtr file, subject; }
  [StructLayout(LayoutKind.Sequential)] struct TRUSTDATA {
    public int cb; public IntPtr policy, sip; public uint ui, revocation, union; public IntPtr file; public uint action; public IntPtr state, url; public uint flags, context; public IntPtr settings;
  }
  [DllImport("wintrust.dll")] static extern int WinVerifyTrust(IntPtr h, ref Guid action, ref TRUSTDATA data);
  #endregion

  class Win { public IntPtr H; public uint Pid; public string Title; public string Proc; public RECT R; }

  static readonly HashSet<uint> Own = new HashSet<uint>();
  static readonly Dictionary<uint, string> ProcNames = new Dictionary<uint, string>();

  static string ProcName(uint pid) {
    string n;
    if (ProcNames.TryGetValue(pid, out n)) return n;
    try { using (var p = Process.GetProcessById((int)pid)) n = p.ProcessName; } catch { n = "unknown"; }
    if (ProcNames.Count > 500) ProcNames.Clear();  // process ids are reused
    ProcNames[pid] = n;
    return n;
  }
  static string Title(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, s.Capacity); return s.ToString().Trim(); }
  static string Class(IntPtr h) { var s = new StringBuilder(128); GetClassName(h, s, s.Capacity); return s.ToString(); }
  static RECT Bounds(IntPtr h) {
    RECT r;
    // The visible frame; GetWindowRect also counts the invisible resize border.
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
    return r;
  }
  static Obj Rect(double x, double y, double w, double h) {
    return new Obj { { "x", (int)Math.Round(x) }, { "y", (int)Math.Round(y) }, { "width", (int)Math.Round(w) }, { "height", (int)Math.Round(h) } };
  }
  static Obj Rect(RECT r) { return Rect(r.L, r.T, r.R - r.L, r.B - r.T); }

  static List<Win> Windows() {
    var list = new List<Win>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Own.Contains(pid)) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;  // suspended store apps
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true;  // tool windows
      string title = Title(h);
      if (title.Length == 0 || Class(h) == "Progman") return true;
      list.Add(new Win { H = h, Pid = pid, Title = title, Proc = ProcName(pid), R = Bounds(h) });
      return true;
    }, IntPtr.Zero);
    return list;
  }

  /// Everything on screen but Chute, front first; menus and pop-ups have no title. Used to black out hidden apps.
  static Obj[] OnScreen() {
    var list = new List<Obj>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Own.Contains(pid)) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      RECT r = Bounds(h);
      if (r.R <= r.L || r.B <= r.T) return true;
      // Layered, click-through and tool windows may be invisible or see-through.
      bool solid = (GetWindowLong(h, -20) & (0x80000 | 0x20 | 0x80)) == 0;
      list.Add(new Obj { { "app", ProcName(pid) }, { "title", Title(h) }, { "bounds", Rect(r) }, { "solid", solid } });
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }

  /// Apps with a window, also when it is minimized or on another virtual desktop.
  static string[] Apps() {
    var names = new SortedSet<string>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || Title(h) == "" || (GetWindowLong(h, -20) & 0x80) != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Own.Contains(pid)) return true;
      string app = ProcName(pid);
      bool shared = app.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase);
      var cls = new StringBuilder(64); GetClassName(h, cls, cls.Capacity);
      int cloaked;
      // A closed store app leaves a cloaked window behind.
      if ((shared || cls.ToString() == "Windows.UI.Core.CoreWindow") && DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      names.Add(shared ? Title(h) : app);
      return true;
    }, IntPtr.Zero);
    return names.ToArray();
  }

  /// Whether some program keeps the screen on, as a video does.
  static object Awake() {
    uint state;
    if (CallNtPowerInformation(16, IntPtr.Zero, 0, out state, 4) != 0) return null;
    return (state & 2) != 0;
  }

  /// The window the user works in: the foreground one, or the one right behind Chute.
  static Win Target(List<Win> wins, out bool foreground) {
    IntPtr h = GetForegroundWindow();
    uint pid; GetWindowThreadProcessId(h, out pid);
    foreground = h != IntPtr.Zero && !Own.Contains(pid);
    if (foreground) return new Win { H = h, Pid = pid, Title = Title(h), Proc = ProcName(pid), R = Bounds(h) };
    return wins.FirstOrDefault(w => !IsIconic(w.H));
  }

  #region Accessibility
  static readonly HashSet<string> Interactive = new HashSet<string> {
    "Button", "SplitButton", "Hyperlink", "MenuItem", "TabItem", "Edit", "ComboBox", "CheckBox", "RadioButton", "TreeItem",
    "ListItem", "HeaderItem", "DataItem", "Slider", "Spinner", "Document"
  };
  class Step {
    public AutomationElement Node; public int Depth; public bool InPage;
    public Step(AutomationElement node, int depth, bool inPage) { Node = node; Depth = depth; InPage = inPage; }
  }
  class Found { public Obj Node; public int Rank; public int Order; }

  static CacheRequest Cache() {
    var c = new CacheRequest();
    c.TreeScope = TreeScope.Element;
    c.TreeFilter = Automation.ControlViewCondition;
    c.Add(AutomationElement.NameProperty); c.Add(AutomationElement.ControlTypeProperty);
    c.Add(AutomationElement.BoundingRectangleProperty); c.Add(AutomationElement.IsEnabledProperty);
    c.Add(AutomationElement.HasKeyboardFocusProperty); c.Add(AutomationElement.IsOffscreenProperty);
    c.Add(AutomationElement.IsPasswordProperty); c.Add(ValuePattern.ValueProperty); c.Add(TogglePattern.ToggleStateProperty);
    c.Add(SelectionItemPattern.IsSelectedProperty); c.Add(RangeValuePattern.ValueProperty);
    return c;
  }
  static string RoleOf(AutomationElement e) {
    ControlType t = e.Cached.ControlType;
    return t == null ? "" : t.ProgrammaticName.Replace("ControlType.", "");
  }
  static string ValueOf(AutomationElement e) {
    if (e.Cached.IsPassword) return "";
    return e.GetCachedPropertyValue(ValuePattern.ValueProperty, true) as string ?? "";
  }
  static string Cut(string s, int n) { return s.Length > n ? s.Substring(0, n) : s; }

  static object Ask(object o, string member) {
    return o == null ? null : o.GetType().InvokeMember(member, System.Reflection.BindingFlags.GetProperty | System.Reflection.BindingFlags.InvokeMethod, null, o, null);
  }

  /// The folder that Explorer, or a window to open or save, shows. A title only gives its name, and many folders share one.
  static string FolderOf(Win t) {
    string cls = Class(t.H);
    if (cls == "#32770") {
      string shown = "";
      EnumChildWindows(t.H, delegate(IntPtr h, IntPtr l) {
        if (Class(h) != "ToolbarWindow32") return true;
        // "Address: C:\\Users\\me", in the language of Windows.
        var m = Regex.Match(Title(h), @"^[^:\\]{2,20}: (.+)$");
        if (m.Success && Class(GetParent(h)) == "Breadcrumb Parent") shown = m.Groups[1].Value;
        return shown.Length == 0;
      }, IntPtr.Zero);
      return shown;
    }
    if (cls != "CabinetWClass") return "";
    object shell = null;
    try {
      shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
      var here = new List<KeyValuePair<string, string>>();
      foreach (object w in (System.Collections.IEnumerable)Ask(shell, "Windows")) {
        try {
          if (new IntPtr(Convert.ToInt64(Ask(w, "HWND"))) != t.H) continue;
          string path = Ask(Ask(Ask(Ask(w, "Document"), "Folder"), "Self"), "Path") as string ?? "";
          here.Add(new KeyValuePair<string, string>(Ask(w, "LocationName") as string ?? "", path));
        } catch { }
      }
      // Every tab is in the list. The title belongs to the one in front.
      var named = here.Where(p => p.Key.Length > 0 && (t.Title.StartsWith(p.Key, StringComparison.OrdinalIgnoreCase) || t.Title.StartsWith(p.Value, StringComparison.OrdinalIgnoreCase))).Select(p => p.Value).Distinct().ToArray();
      var all = here.Select(p => p.Value).Distinct().ToArray();
      return named.Length == 1 ? named[0] : all.Length == 1 ? all[0] : "";
    } catch { return ""; } finally { if (shell != null) Marshal.ReleaseComObject(shell); }
  }

  static Obj Inspect(Obj cmd) {
    int budget = Int(cmd, "budgetMs", 400), limit = Int(cmd, "limit", 90);
    var wins = Windows();
    bool foreground;
    Win target = Target(wins, out foreground);
    var res = new Obj {
      { "isForeground", foreground }, { "windowTitle", "Desktop" }, { "processName", "explorer" }, { "truncated", false },
      { "openWindows", wins.Take(15).Select(w => new Obj { { "title", w.Title }, { "processName", w.Proc }, { "bounds", Rect(w.R) } }).ToArray() }
    };
    if (target == null) { res["isForeground"] = true; res["nodes"] = new Obj[0]; return res; }
    res["windowTitle"] = target.Title; res["processName"] = target.Proc; res["windowBounds"] = Rect(target.R);
    res["folder"] = FolderOf(target);

    var clock = Stopwatch.StartNew();
    var found = new List<Found>();
    var queue = new Queue<Step>();
    int visited = 0;
    bool truncated = false;
    string url = "", page = "";
    using (Cache().Activate()) {
      // Menus and drop-downs are separate top-level windows of the same process: read them first.
      EnumWindows(delegate(IntPtr h, IntPtr l) {
        uint pid; GetWindowThreadProcessId(h, out pid);
        if (pid == target.Pid && h != target.H && IsWindowVisible(h) && (Class(h) == "#32768" || GetWindow(h, 4) == target.H)) {
          try { queue.Enqueue(new Step(AutomationElement.FromHandle(h), 0, false)); } catch { }
        }
        return true;
      }, IntPtr.Zero);
      try { queue.Enqueue(new Step(AutomationElement.FromHandle(target.H), 0, false)); } catch { }

      while (queue.Count > 0) {
        if (clock.ElapsedMilliseconds > budget || visited > 4000 || found.Count >= limit * 3) { truncated = true; break; }
        var item = queue.Dequeue();
        if (item.Depth >= 30) continue;
        AutomationElementCollection kids;
        try { kids = item.Node.FindAll(TreeScope.Children, Automation.ControlViewCondition); } catch { continue; }
        int taken = 0;
        foreach (AutomationElement e in kids) {
          if (++taken > 200) { truncated = true; break; }
          visited++;
          try {
            var info = e.Cached;
            if (info.IsOffscreen) continue;
            string role = RoleOf(e), name = info.Name ?? "";
            System.Windows.Rect r = info.BoundingRectangle;
            bool acts = Interactive.Contains(role);
            string value = role == "Edit" || role == "ComboBox" || role == "Document" ? ValueOf(e) : "";
            // Text inside a page can hold any address. Only the outermost document and the bar outside it count, the document first.
            if (!item.InPage && role == "Document" && page.Length == 0 && value.StartsWith("http", StringComparison.OrdinalIgnoreCase)) page = value;
            if (!item.InPage && url.Length == 0 && (role == "Edit" || role == "ComboBox") && LooksLikeUrl(name, value)) url = value;
            if (role == "Edit" && name.Length == 0) name = "Text field";
            bool label = (role == "Text" || role == "Header") && name.Length > 1;
            if ((acts || label) && role != "Document" && name.Length > 0 && !r.IsEmpty && r.Width > 4 && r.Height > 4) {
              var node = new Obj {
                { "role", role == "SplitButton" ? "Button" : role }, { "name", Cut(name, 120) }, { "bounds", Rect(r.X, r.Y, r.Width, r.Height) },
                { "enabled", info.IsEnabled }, { "focused", info.HasKeyboardFocus }
              };
              if (role == "Slider") { object at = e.GetCachedPropertyValue(RangeValuePattern.ValueProperty, true); if (at is double) value = ((double)at).ToString(System.Globalization.CultureInfo.InvariantCulture); }
              if (value.Length > 0) node["value"] = Cut(value, 80);
              if (role == "CheckBox") { object on = e.GetCachedPropertyValue(TogglePattern.ToggleStateProperty, true); if (on is ToggleState) node["checked"] = (ToggleState)on == ToggleState.On; }
              if (role == "RadioButton") { object on = e.GetCachedPropertyValue(SelectionItemPattern.IsSelectedProperty, true); if (on is bool) node["checked"] = on; }
              found.Add(new Found { Node = node, Order = found.Count, Rank = info.HasKeyboardFocus ? 0 : acts && info.IsEnabled ? 1 : 2 });
            }
            queue.Enqueue(new Step(e, item.Depth + 1, item.InPage || role == "Document"));
          } catch { }
        }
      }
    }
    var top = found.OrderBy(f => f.Rank).ThenBy(f => f.Order).Take(limit).ToArray();
    for (int i = 0; i < top.Length; i++) top[i].Node["id"] = "uia-" + i;
    res["nodes"] = top.Select(f => f.Node).ToArray();
    res["activeUrl"] = page.Length > 0 ? page : url;
    res["truncated"] = truncated;
    return res;
  }

  static bool LooksLikeUrl(string name, string value) {
    if (value.Length == 0 || value.Contains(" ")) return false;
    return Regex.IsMatch(name, "Address|Adres|Adresse|URL|zoekbalk|search bar|omnibox|Location", RegexOptions.IgnoreCase)
      || Regex.IsMatch(value, @"^(https?://|[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(/|\?|$))");
  }

  static Obj Fingerprint() {
    var wins = Windows();
    bool foreground;
    Win t = Target(wins, out foreground);
    if (t == null) return new Obj { { "value", "none" } };
    var sb = new StringBuilder();
    sb.Append(t.H).Append('|').Append(t.Title).Append('|').Append(t.R.L).Append(',').Append(t.R.T).Append(',').Append(t.R.R).Append(',').Append(t.R.B).Append('|').Append(wins.Count);
    uint pid; uint thread = GetWindowThreadProcessId(t.H, out pid);
    var gui = new GUITHREADINFO(); gui.cb = Marshal.SizeOf(typeof(GUITHREADINFO));
    if (GetGUIThreadInfo(thread, ref gui)) sb.Append('|').Append(gui.focus).Append('|').Append(gui.flags).Append('|').Append(gui.caretRect.L).Append(',').Append(gui.caretRect.T);
    try {
      using (Cache().Activate()) {
        var f = AutomationElement.FocusedElement;
        string v = ValueOf(f);
        sb.Append('|').Append(RoleOf(f)).Append('|').Append(f.Cached.Name).Append('|').Append(v.Length > 80 ? v.Substring(v.Length - 80) : v).Append('|').Append(f.Cached.BoundingRectangle);
      }
    } catch { }
    return new Obj { { "value", sb.ToString() }, { "processName", t.Proc }, { "isForeground", foreground }, { "windowBounds", Rect(t.R) } };
  }
  #endregion

  #region Input
  static int Int(Obj c, string k, int fallback) { object v; return c.TryGetValue(k, out v) && v != null ? (int)Math.Round(Convert.ToDouble(v)) : fallback; }
  static int Req(Obj c, string k) { object v; if (!c.TryGetValue(k, out v) || v == null) throw new Exception("Missing coordinates"); return (int)Math.Round(Convert.ToDouble(v)); }
  static string Str(Obj c, string k) { object v; return c.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

  static void Send(params INPUT[] i) {
    if (SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(INPUT))) != i.Length)
      throw new Exception("Windows blocked the input. The window probably belongs to a program running as administrator.");
  }
  static INPUT Mouse(uint flags, int data) { var i = new INPUT { type = 0 }; i.u.mi = new MOUSEINPUT { dwFlags = flags, mouseData = data }; return i; }
  static INPUT Key(ushort vk, bool up) {
    var i = new INPUT { type = 1 };
    // Arrows, Home, End, Insert, Delete, Page keys and the Windows keys are "extended"; without the flag they act as numpad keys.
    bool ext = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C;
    i.u.ki = new KEYBDINPUT { vk = vk, scan = (ushort)MapVirtualKey(vk, 0), flags = (up ? 2u : 0u) | (ext ? 1u : 0u) };
    return i;
  }
  static INPUT Char(char ch, bool up) { var i = new INPUT { type = 1 }; i.u.ki = new KEYBDINPUT { scan = ch, flags = 4u | (up ? 2u : 0u) }; return i; }

  static void MoveTo(int x, int y) {
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
    if (x < vx - 1 || y < vy - 1 || x > vx + vw || y > vy + vh) throw new Exception("Point (" + x + ", " + y + ") is outside every display");
    SetCursorPos(x, y);
  }
  static void Click(Obj c) {
    MoveTo(Req(c, "x"), Req(c, "y"));
    Thread.Sleep(12);
    string b = Str(c, "button");
    uint down = b == "right" ? 0x8u : 0x2u, up = b == "right" ? 0x10u : 0x4u;
    for (int i = 0; i < (b == "double" ? 2 : 1); i++) {
      if (i > 0) Thread.Sleep(45);
      Send(Mouse(down, 0)); Thread.Sleep(15); Send(Mouse(up, 0));
    }
  }
  static void Scroll(Obj c) {
    if (c.ContainsKey("x") && c["x"] != null) { MoveTo(Req(c, "x"), Req(c, "y")); Thread.Sleep(10); }
    // Whole wheel notches: many programs ignore fractions.
    int left = -Int(c, "deltaY", 0), notches = Math.Max(1, (int)Math.Round(Math.Abs(left) / 120.0));
    for (int i = 0; i < Math.Min(notches, 30); i++) { Send(Mouse(0x800, Math.Sign(left) * 120)); Thread.Sleep(8); }
  }
  static void Drag(Obj c) {
    int x1 = Req(c, "fromX"), y1 = Req(c, "fromY"), x2 = Req(c, "toX"), y2 = Req(c, "toY");
    int ms = Math.Max(120, Math.Min(1500, Int(c, "durationMs", 240))), steps = Math.Max(8, ms / 12);
    MoveTo(x1, y1); Thread.Sleep(15);
    Send(Mouse(0x2, 0)); Thread.Sleep(40);
    try {
      for (int i = 1; i <= steps; i++) {
        SetCursorPos(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
        Send(Mouse(0x1, 0));  // some programs follow only real move events
        Thread.Sleep(ms / steps);
      }
      Thread.Sleep(40);
    } finally { Send(Mouse(0x4, 0)); }
  }
  static bool held;
  // One part of a drag that somebody makes live.
  static void Pointer(Obj c) {
    string phase = Str(c, "phase");
    if (phase == "up") { try { MoveTo(Req(c, "x"), Req(c, "y")); Send(Mouse(0x1, 0)); } finally { LetGo(); } return; }
    if (phase == "down") LetGo();
    MoveTo(Req(c, "x"), Req(c, "y"));
    Send(Mouse(0x1, 0));
    if (phase == "down") { Thread.Sleep(8); Send(Mouse(0x2, 0)); held = true; }
  }
  // A button that stays down makes the computer unusable, so this is also done when Chute is gone.
  static void LetGo() { if (!held) return; held = false; Send(Mouse(0x4, 0)); }

  static readonly Dictionary<string, ushort> Vk = new Dictionary<string, ushort> {
    { "return", 0x0D }, { "escape", 0x1B }, { "tab", 0x09 }, { "space", 0x20 }, { "backspace", 0x08 }, { "delete", 0x2E }, { "insert", 0x2D },
    { "up", 0x26 }, { "down", 0x28 }, { "left", 0x25 }, { "right", 0x27 }, { "home", 0x24 }, { "end", 0x23 }, { "pageup", 0x21 }, { "pagedown", 0x22 },
    { "ctrl", 0x11 }, { "alt", 0x12 }, { "shift", 0x10 }, { "meta", 0x5B }
  };
  static ushort KeyCode(string key, out bool shift) {
    shift = false;
    ushort v;
    if (Vk.TryGetValue(key, out v)) return v;
    var f = Regex.Match(key, @"^f(\d{1,2})$");
    if (f.Success) { int n = int.Parse(f.Groups[1].Value); if (n >= 1 && n <= 24) return (ushort)(0x6F + n); }
    if (key.Length == 1) {
      short s = VkKeyScan(key[0]);
      if (s != -1) { shift = (s & 0x100) != 0; return (ushort)(s & 0xFF); }
    }
    throw new Exception("Unsupported key \"" + key + "\"");
  }
  static void Press(IEnumerable<string> mods, string key, int holdMs) {
    bool shift = false;
    ushort main = key.Length == 0 ? (ushort)0 : KeyCode(key, out shift);
    var codes = mods.Select(m => Vk[m]).ToList();
    if (shift && !codes.Contains(0x10)) codes.Add(0x10);
    foreach (var m in codes) Send(Key(m, false));
    try {
      if (main != 0) { Send(Key(main, false)); Thread.Sleep(Math.Max(8, Math.Min(2500, holdMs))); Send(Key(main, true)); }
    } finally { for (int i = codes.Count - 1; i >= 0; i--) Send(Key(codes[i], true)); }
  }
  static string[] Mods(Obj c) {
    object v;
    if (!c.TryGetValue("modifiers", out v) || !(v is System.Collections.IEnumerable)) return new string[0];
    return ((System.Collections.IEnumerable)v).Cast<object>().Select(o => o.ToString()).Where(m => Vk.ContainsKey(m)).ToArray();
  }

  static void TypeText(Obj c) {
    bool hides = false;
    try { hides = AutomationElement.FocusedElement.Current.IsPassword; } catch { }
    if (hides) throw new Exception("This is a password field. Never type a password: use sign_in");
    string text = Str(c, "text").Replace("\r\n", "\n");
    // Long, multi-line or non-ASCII text is pasted: typing it key by key is slow and newlines would submit forms.
    if (text.Length > 24 || text.Any(ch => ch < ' ' || ch > '~')) {
      System.Windows.Forms.DataObject saved = null;
      try {
        var old = System.Windows.Forms.Clipboard.GetDataObject();
        if (old != null) {
          saved = new System.Windows.Forms.DataObject();
          foreach (string f in old.GetFormats(false)) { try { object d = old.GetData(f, false); if (d != null) saved.SetData(f, d); } catch { } }
        }
      } catch { }
      System.Windows.Forms.Clipboard.SetDataObject(text.Replace("\n", "\r\n"), true, 10, 30);
      Press(new[] { "ctrl" }, "v", 10);
      Thread.Sleep(150);
      if (saved != null && saved.GetFormats(false).Length > 0) { try { System.Windows.Forms.Clipboard.SetDataObject(saved, true, 5, 30); } catch { } }
    } else {
      foreach (char ch in text) { Send(Char(ch, false), Char(ch, true)); Thread.Sleep(2); }
    }
    object enter;
    if (c.TryGetValue("pressEnter", out enter) && enter is bool && (bool)enter) { Thread.Sleep(25); Press(new string[0], "return", 10); }
  }

  /// Clipboard history, cloud clipboard and clipboard managers that follow Microsoft's rules skip it. Returns what to clear it with.
  static object CopySecret(string text) {
    var data = new System.Windows.Forms.DataObject();
    data.SetData(System.Windows.Forms.DataFormats.UnicodeText, text);
    foreach (string mark in new[] { "ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard" })
      data.SetData(mark, new MemoryStream(new byte[4]));
    System.Windows.Forms.Clipboard.SetDataObject(data, true, 10, 30);
    return (long)GetClipboardSequenceNumber();
  }
  static void ClearSecret(Obj c) {
    object mark;
    if (c.TryGetValue("mark", out mark) && mark != null && Convert.ToInt64(mark) == GetClipboardSequenceNumber()) System.Windows.Forms.Clipboard.Clear();
  }
  #endregion

  #region Signing in
  static readonly Dictionary<string, string> Signers = new Dictionary<string, string>();
  static readonly Dictionary<string, string> Browsers = new Dictionary<string, string> {
    { "chrome", "Google LLC" }, { "msedge", "Microsoft Corporation" }, { "firefox", "Mozilla Corporation" }, { "brave", "Brave Software, Inc." },
    { "opera", "Opera" }, { "vivaldi", "Vivaldi" }
  };
  /// These run anybody's program under their own maker's signature, so the signature says nothing.
  static readonly HashSet<string> Hosts = new HashSet<string> {
    "java", "javaw", "python", "pythonw", "py", "pyw", "node", "electron", "powershell", "pwsh", "powershell_ise", "cmd", "conhost", "wscript", "cscript", "mshta",
    "rundll32", "dllhost", "regsvr32", "msedgewebview2", "dotnet", "autohotkey", "autohotkey64", "windowsterminal", "openconsole", "applicationframehost"
  };

  static string PathOf(uint pid, out string package) {
    package = "";
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return "";
    try {
      var family = new StringBuilder(256); uint f = 256;
      if (GetPackageFamilyName(p, ref f, family) == 0) package = family.ToString();
      var path = new StringBuilder(2048); uint n = 2048;
      return QueryFullProcessImageName(p, 0, path, ref n) ? path.ToString() : "";
    } finally { CloseHandle(p); }
  }

  /// The organization that signed this file, or "" without a valid signature. Remembered until the file changes.
  static string SignerOf(string path) {
    if (path.Length == 0) return "";
    string key;
    try { var info = new FileInfo(path); key = path + "|" + info.Length + "|" + info.LastWriteTimeUtc.Ticks; } catch { return ""; }
    string known;
    if (Signers.TryGetValue(key, out known)) return known;
    string signer = "";
    try { if (Trusted(path)) signer = Organization(X509Certificate.CreateFromSignedFile(path)); } catch { }
    Signers[key] = signer;
    return signer;
  }
  static string Organization(X509Certificate c) {
    string all = new X509Certificate2(c).SubjectName.Decode(X500DistinguishedNameFlags.UseNewLines | X500DistinguishedNameFlags.DoNotUseQuotes);
    var line = all.Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.StartsWith("O="));
    return line == null ? "" : line.Substring(2).Trim();
  }
  static bool Trusted(string path) {
    var file = new TRUSTFILE { path = path }; file.cb = Marshal.SizeOf(typeof(TRUSTFILE));
    IntPtr mem = Marshal.AllocHGlobal(file.cb);
    try {
      Marshal.StructureToPtr(file, mem, false);
      // No window, no download: revocation is only checked with what the computer already has.
      var data = new TRUSTDATA { ui = 2, union = 1, file = mem, action = 1, flags = 0x1000 }; data.cb = Marshal.SizeOf(typeof(TRUSTDATA));
      var generic = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
      int result = WinVerifyTrust(new IntPtr(-1), ref generic, ref data);
      data.action = 2;
      WinVerifyTrust(new IntPtr(-1), ref generic, ref data);
      return result == 0;
    } finally { Marshal.DestroyStructure(mem, typeof(TRUSTFILE)); Marshal.FreeHGlobal(mem); }
  }

  class Field { public AutomationElement Node; public string Ref, Name, Top, Frame; public bool Password, Empty, Focused, Unclear; public System.Windows.Rect R; }
  class Where { public IntPtr H; public string Name, Id, Publisher, Top, Frame; public bool Browser, Disagree; public List<Field> Fields = new List<Field>(); }
  class Spot { public AutomationElement Node; public int Depth; public string Top, Frame; public bool Unclear; }

  static string RefOf(AutomationElement e) { return string.Join(".", e.GetRuntimeId()); }

  /// Which program and page is in front, from the system only. Null when Chute itself or nothing is in front.
  static Where Here() {
    IntPtr h = GetForegroundWindow();
    uint pid; GetWindowThreadProcessId(h, out pid);
    if (h == IntPtr.Zero || Own.Contains(pid)) return null;
    if (ProcName(pid).Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) {
      // The frame belongs to Windows, the app inside it to its maker.
      uint frame = pid, inside = 0;
      EnumChildWindows(h, delegate(IntPtr child, IntPtr l) {
        uint p; GetWindowThreadProcessId(child, out p);
        if (p != frame && Class(child) == "Windows.UI.Core.CoreWindow") inside = p;
        return true;
      }, IntPtr.Zero);
      if (inside != 0) pid = inside;
    }
    string package, path = PathOf(pid, out package), exe = path.Length > 0 ? Path.GetFileNameWithoutExtension(path).ToLowerInvariant() : "";
    var w = new Where { H = h, Name = Title(h), Id = package.Length > 0 ? package : exe, Publisher = "", Top = "", Frame = "" };
    string signer = SignerOf(path), maker;
    w.Browser = Browsers.TryGetValue(exe, out maker) && (signer == maker || ((maker == "Opera" || maker == "Vivaldi") && signer.StartsWith(maker + " ")));
    // Windows checks a package's signature when it is installed; its family name ends in a mark of the maker.
    if (package.Length > 0) w.Publisher = package.Substring(package.LastIndexOf('_') + 1);
    if (signer.Length > 0) w.Publisher = signer;
    if (Hosts.Contains(exe)) w.Publisher = "";
    if (exe.Length > 0) w.Name = exe;
    try { w.Name = FileVersionInfo.GetVersionInfo(path).FileDescription ?? w.Name; } catch { }

    string bar = "";
    var clock = Stopwatch.StartNew();
    var all = new List<Field>();
    var tops = new List<string>();
    var queue = new Queue<Spot>();
    var cache = Cache(); cache.Add(AutomationElement.AutomationIdProperty); cache.Add(AutomationElement.ClassNameProperty);
    using (cache.Activate()) {
      queue.Enqueue(new Spot { Node = AutomationElement.FromHandle(h), Top = "", Frame = "" });
      int visited = 0;
      while (queue.Count > 0) {
        // Half a page is no answer: the part that was not read could say something else.
        if (clock.ElapsedMilliseconds > 2500 || visited > 12000) throw new Exception("The window is too large to look through");
        var at = queue.Dequeue();
        if (at.Depth >= 60) continue;
        AutomationElementCollection kids;
        try { kids = at.Node.FindAll(TreeScope.Children, Automation.ControlViewCondition); } catch { continue; }
        foreach (AutomationElement e in kids) {
          visited++;
          var info = e.Cached;
          if (info.IsOffscreen) continue;
          string role = RoleOf(e), id = info.AutomationId ?? "";
          var next = new Spot { Node = e, Depth = at.Depth + 1, Top = at.Top, Frame = at.Frame, Unclear = at.Unclear };
          if (w.Browser && role == "Document") {
            string address = ValueOf(e);
            if (at.Top.Length == 0) {
              next.Top = next.Frame = address.Length > 0 ? address : "unknown:";
              tops.Add(next.Top);
            }
            // A page can call any part of itself a document, but cannot give that part an address. A frame has one.
            else if (exe == "firefox") next.Unclear = true;  // not known for certain what Firefox tells here
            else if (address.Length > 0) next.Frame = address;
            else if (id == "RootWebArea") next.Unclear = true;
          }
          bool edit = role == "Edit" || (role == "ComboBox" && info.IsEnabled);
          if (edit && w.Browser && at.Top.Length == 0) {
            if (id == "urlbar-input" || (info.ClassName ?? "").StartsWith("Omnibox")) bar = ValueOf(e);
          } else if (edit && info.IsEnabled && !info.BoundingRectangle.IsEmpty) {
            object v = e.GetCachedPropertyValue(ValuePattern.ValueProperty, true);
            all.Add(new Field { Node = e, Ref = RefOf(e), Name = Cut(info.Name ?? "", 120), Top = next.Top, Frame = next.Frame, Unclear = next.Unclear, Password = info.IsPassword,
              Empty = !(v is string) || ((string)v).Length == 0, Focused = info.HasKeyboardFocus, R = info.BoundingRectangle });
          }
          queue.Enqueue(next);
        }
      }
    }
    // One page at a time: the one with the cursor, else the one that asks for a password.
    var lead = all.FirstOrDefault(f => f.Focused) ?? all.FirstOrDefault(f => f.Password) ?? all.FirstOrDefault();
    if (lead != null && !lead.Password && !all.Any(f => f.Password && f.Top == lead.Top && f.Frame == lead.Frame)) lead = all.FirstOrDefault(f => f.Password) ?? lead;
    w.Top = lead != null ? lead.Top : tops.FirstOrDefault() ?? "";
    w.Frame = lead != null ? lead.Frame : w.Top;
    w.Fields = lead == null ? all : all.Where(f => f.Top == w.Top && f.Frame == w.Frame && f.Unclear == lead.Unclear).ToList();
    w.Disagree = (lead != null && lead.Unclear) || (bar.Length > 0 && w.Top.Length > 0 && HostOf(bar) != HostOf(w.Top));
    return w;
  }

  /// "https://www.Example.com:80/x" and "example.com:80/x" are the same place in an address bar.
  static string HostOf(string address) {
    string s = Regex.Replace(address.Trim(), "^[a-zA-Z][a-zA-Z0-9+.-]*://", "");
    s = Regex.Replace(Regex.Split(s, @"[/?#\\]")[0], @"^.*@", "").ToLowerInvariant();
    if (s.StartsWith("www.")) s = s.Substring(4);
    try { if (s.Any(ch => ch > '~')) s = new System.Globalization.IdnMapping().GetAscii(s); } catch { }
    return Regex.Replace(s, @":(80|443)$", "");
  }

  static object Identify() {
    var w = Here();
    if (w == null) return null;
    var app = new Obj { { "name", w.Name }, { "id", w.Id }, { "browser", w.Browser } };
    if (w.Publisher.Length > 0) app["publisher"] = w.Publisher;
    var res = new Obj { { "app", app }, { "fields", w.Fields.Take(60).Select(f => new Obj {
      { "ref", f.Ref }, { "kind", f.Password ? "password" : "text" }, { "name", f.Name }, { "empty", f.Empty }, { "focused", f.Focused }, { "bounds", Rect(f.R.X, f.R.Y, f.R.Width, f.R.Height) }
    }).ToArray() } };
    if (w.Browser) res["page"] = new Obj { { "top", w.Top }, { "frame", w.Frame } };
    if (w.Disagree) res["disagree"] = true;
    return res;
  }

  static bool Still(Where w, HashSet<string> places, bool password) {
    if (GetForegroundWindow() != w.H) return false;
    try {
      var f = AutomationElement.FocusedElement;
      return f != null && places.Contains(RefOf(f)) && f.Current.IsPassword == password && GetForegroundWindow() == w.H;
    } catch { return false; }
  }

  /// How much is in a field, also in one that hides it. -1 when it does not tell.
  static int LengthOf(AutomationElement e) {
    try { var v = e.GetCurrentPropertyValue(ValuePattern.ValueProperty, true) as string; return v == null ? -1 : v.Length; } catch { return -1; }
  }

  /// Types without the clipboard, and stops at the first character that would go somewhere else.
  static Obj FillSecret(Obj c) {
    var stopped = new Obj { { "typed", "stopped" } };
    string text = Str(c, "text"), reference = Str(c, "ref");
    object e, p, n;
    var expect = c.TryGetValue("expect", out e) ? e as Obj : null;
    bool password = c.TryGetValue("password", out p) && p is bool && (bool)p, enter = c.TryGetValue("enter", out n) && n is bool && (bool)n;
    if (expect == null || text.Length == 0 || text.Any(char.IsControl)) return stopped;
    Func<Where, bool> right = x => x != null && !x.Disagree && x.Id == Str(expect, "app") && x.Publisher == Str(expect, "publisher")
      && (!x.Browser || (x.Top == Str(expect, "top") && x.Frame == Str(expect, "frame"))) && x.Browser == (Str(expect, "top").Length > 0);
    var w = Here();
    if (!right(w)) return stopped;
    var field = w.Fields.FirstOrDefault(f => f.Ref == reference);
    if (field == null || field.Password != password) return stopped;
    // Boxes for one digit each move the cursor themselves; then any field of this page will do.
    object m;
    bool moves = c.TryGetValue("moves", out m) && m is bool && (bool)m;
    var only = new HashSet<string> { reference };
    var places = moves ? new HashSet<string>(w.Fields.Select(f => f.Ref)) : only;
    if (!Still(w, only, password)) {
      try { field.Node.SetFocus(); } catch { return stopped; }
      var clock = Stopwatch.StartNew();
      while (!Still(w, only, password)) { if (clock.ElapsedMilliseconds > 800) return stopped; Thread.Sleep(15); }
    }
    if (!field.Empty) Press(new[] { "ctrl" }, "a", 10);
    bool tells = !moves;
    for (int i = 0; i < text.Length; i++) {
      if (!Still(w, places, password)) return stopped;
      if (char.IsHighSurrogate(text[i]) && i + 1 < text.Length) { Send(Char(text[i], false), Char(text[i], true), Char(text[i + 1], false), Char(text[i + 1], true)); i++; }
      else Send(Char(text[i], false), Char(text[i], true));
      if (moves) { Thread.Sleep(60); continue; }
      // The page moves the cursor only once it has the character. Without waiting for that, the next ones are on their way already.
      Thread.Sleep(tells ? 8 : 25);
      var waited = Stopwatch.StartNew();
      while (tells && LengthOf(field.Node) != i + 1) {
        if (!Still(w, places, password)) return stopped;
        if (waited.ElapsedMilliseconds > 400) tells = false;
        else Thread.Sleep(4);
      }
    }
    if (enter) {
      Thread.Sleep(30);
      var after = Here();
      if (!right(after) || after.H != w.H || !Still(w, places, password)) return stopped;
      Press(new string[0], "return", 10);
    }
    return new Obj { { "typed", "all" } };
  }
  #endregion

  #region Apps
  static bool Activate(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    if (GetForegroundWindow() == h) return true;
    uint pid, fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid), me = GetCurrentThreadId();
    // Windows only lets the thread that owns the foreground pass it on.
    bool attached = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    BringWindowToTop(h); SetForegroundWindow(h);
    if (attached) AttachThreadInput(me, fg, false);
    if (!Wait(h, 150)) { Send(Key(0x12, false), Key(0x12, true)); SetForegroundWindow(h); }
    return Wait(h, 600);
  }
  static bool Wait(IntPtr h, int ms) {
    var c = Stopwatch.StartNew();
    while (c.ElapsedMilliseconds < ms) { if (GetForegroundWindow() == h) return true; Thread.Sleep(10); }
    return GetForegroundWindow() == h;
  }
  static readonly Dictionary<string, string> Alias = new Dictionary<string, string> {
    { "google chrome", "chrome" }, { "microsoft edge", "msedge" }, { "edge", "msedge" }, { "visual studio code", "code" }, { "vscode", "code" },
    { "vs code", "code" }, { "file explorer", "explorer" }, { "finder", "explorer" }, { "files", "explorer" }, { "word", "winword" }, { "microsoft word", "winword" },
    { "microsoft excel", "excel" }, { "powerpoint", "powerpnt" }, { "terminal", "windowsterminal" }, { "calculator", "calc" }
  };
  static Win Match(string app, string title) {
    var wins = Windows();
    string alias;
    if (!Alias.TryGetValue(app, out alias)) alias = app;
    Func<Win, bool> titled = w => title.Length > 0 && w.Title.ToLowerInvariant().Contains(title);
    Func<Win, bool> named = w => app.Length > 0 && (w.Proc.ToLowerInvariant() == alias || w.Proc.ToLowerInvariant().Contains(alias) || w.Title.ToLowerInvariant().Contains(app));
    return wins.FirstOrDefault(w => named(w) && titled(w)) ?? wins.FirstOrDefault(w => app.Length > 0 && w.Proc.ToLowerInvariant() == alias)
      ?? wins.FirstOrDefault(named) ?? wins.FirstOrDefault(titled);
  }
  static void Launch(string app) {
    if (!Regex.IsMatch(app, @"^[\p{L}\p{N} .+_-]{1,60}$")) throw new Exception("Not an application name: \"" + app + "\"");
    string alias;
    if (!Alias.TryGetValue(app, out alias)) alias = app;
    foreach (var root in new[] { Environment.SpecialFolder.CommonPrograms, Environment.SpecialFolder.Programs }) {
      string dir = Environment.GetFolderPath(root);
      if (!Directory.Exists(dir)) continue;
      string link = null;
      try {
        link = Directory.EnumerateFiles(dir, "*.lnk", SearchOption.AllDirectories)
          .Where(f => Path.GetFileNameWithoutExtension(f).ToLowerInvariant().Contains(app))
          .OrderBy(f => Path.GetFileNameWithoutExtension(f).Length).FirstOrDefault();
      } catch { }
      if (link != null) { Process.Start(new ProcessStartInfo(link) { UseShellExecute = true }); return; }
    }
    try { Process.Start(new ProcessStartInfo(alias) { UseShellExecute = true }); }
    catch { throw new Exception("No window or installed app matches \"" + app + "\""); }
  }
  static Obj FocusWindow(Obj c) {
    string app = Str(c, "appName").Trim().ToLowerInvariant(), title = Str(c, "titleContains").Trim().ToLowerInvariant();
    if (app.EndsWith(".exe")) app = app.Substring(0, app.Length - 4);
    Win w = Match(app, title);
    bool launched = false;
    if (w == null) {
      Launch(app);
      launched = true;
      var clock = Stopwatch.StartNew();
      while (w == null && clock.ElapsedMilliseconds < 7000) { Thread.Sleep(60); w = Match(app, ""); }
      if (w == null) throw new Exception("\"" + app + "\" was started but no window appeared");
    }
    if (!Activate(w.H)) throw new Exception("\"" + w.Title + "\" did not come to the front");
    return new Obj { { "title", w.Title }, { "processName", w.Proc }, { "launched", launched } };
  }
  static void OpenUrl(Obj c) {
    string url = Str(c, "url"), browser = Str(c, "browser").ToLowerInvariant();
    if (!Regex.IsMatch(url, "^(https?|mailto):[^\"\\s]+$", RegexOptions.IgnoreCase)) throw new Exception("Refused URL");
    string exe = browser.Contains("chrome") ? "chrome" : browser.Contains("edge") ? "msedge" : browser.Contains("firefox") ? "firefox" : browser.Contains("brave") ? "brave"
      : browser.Contains("opera") ? "opera" : browser.Contains("vivaldi") ? "vivaldi" : null;
    if (exe != null) { try { Process.Start(new ProcessStartInfo(exe, "\"" + url + "\"") { UseShellExecute = true }); return; } catch { } }
    Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
  }
  #endregion

  static object Handle(Obj c) {
    switch (Str(c, "op")) {
      case "ping": return "pong";
      case "permissions": return new Obj { { "accessibility", true }, { "screen", true } };
      case "inspect": return Inspect(c);
      case "identify": return Identify();
      case "fill_secret": try { return FillSecret(c); } catch { throw new Exception("The field could not be filled in"); }
      case "fingerprint": return Fingerprint();
      case "windows": return OnScreen();
      case "apps": return Apps();
      case "awake": return Awake();
      case "move": MoveTo(Req(c, "x"), Req(c, "y")); return null;
      case "click": Click(c); return null;
      case "scroll": Scroll(c); return null;
      case "type": TypeText(c); return null;
      case "hotkey": Press(Mods(c), Str(c, "key"), 12); return null;
      case "key_hold": Press(Mods(c), Str(c, "key"), Int(c, "durationMs", 100)); return null;
      case "drag": Drag(c); return null;
      case "pointer": Pointer(c); return null;
      case "clipboard_write": System.Windows.Forms.Clipboard.SetDataObject(Str(c, "text"), true, 10, 30); return null;
      case "clipboard_secret": return CopySecret(Str(c, "text"));
      case "clipboard_clear": ClearSecret(c); return null;
      case "focus_window": return FocusWindow(c);
      case "open_url": OpenUrl(c); return null;
    }
    throw new Exception("Unknown op: " + Str(c, "op"));
  }

  public static void Run() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    foreach (string p in (Environment.GetEnvironmentVariable("CHUTE_OWN_PIDS") ?? "").Split(',')) { uint pid; if (uint.TryParse(p, out pid)) Own.Add(pid); }
    Own.Add((uint)Process.GetCurrentProcess().Id);
    var json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
    Console.Out.WriteLine("{\"ready\":true}"); Console.Out.Flush();
    // Whoever copies something last owns a window that Windows sends messages to. This thread has to keep answering those:
    // otherwise the next copy in any program waits five seconds. So another thread waits for the commands.
    var lines = new Queue<string>();
    var arrived = new AutoResetEvent(false);
    var handles = new[] { arrived.SafeWaitHandle.DangerousGetHandle() };
    var reader = new Thread(delegate() {
      string read;
      do { read = Console.In.ReadLine(); lock (lines) lines.Enqueue(read); arrived.Set(); } while (read != null);
    });
    reader.IsBackground = true;
    reader.Start();
    while (true) {
      string line = null;
      bool any;
      lock (lines) { any = lines.Count > 0; if (any) line = lines.Dequeue(); }
      if (!any) {
        MsgWaitForMultipleObjectsEx(1, handles, 0xFFFFFFFF, 0x4FF, 4);  // any message, also one that already waits
        System.Windows.Forms.Application.DoEvents();
        continue;
      }
      if (line == null) { LetGo(); break; }
      if (line.Trim().Length == 0) continue;
      var reply = new Obj();
      try {
        Obj cmd;
        // The serializer repeats its input in an error, and that may be a password.
        try { cmd = json.Deserialize<Obj>(line); } catch { throw new Exception("Unreadable command"); }
        reply["id"] = Str(cmd, "id");
        object data = Handle(cmd);
        reply["ok"] = true;
        if (data != null) reply["data"] = data;
      } catch (Exception e) { reply["ok"] = false; reply["error"] = e.Message; }
      Console.Out.WriteLine(json.Serialize(reply)); Console.Out.Flush();
    }
  }
}
'@
[ChuteWorker]::Run()
