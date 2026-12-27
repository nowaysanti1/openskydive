using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Automation;
namespace Sky {
  public class El { public string name, type, url; public int i, x, y, w, h; public bool password; }
  public class Target { public long hwnd; public int pid, x, y, w, h; public string title, process; public bool elevated; }
  public class Focus { public bool known, password, editable; public string name, type; }
  public static class Control {
    [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct RC { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public int data; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI m; [FieldOffset(0)] public KI k; }
    [StructLayout(LayoutKind.Sequential)] struct IN { public uint type; public U u; }
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, IN[] i, int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RC v, int n);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int c, out int v, int n, out int r);

    static readonly object gate = new object();
    static volatile bool active, stopped, injecting, real;
    static int stopKey = 0x1B;
    static int round; // cada vigia só vale para a sua ronda
    static PT expected;
    static TextWriter log;
    public static void Dpi() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
    // Enquanto trabalha, vigia a tecla Esc; o rato só quando está a usar o verdadeiro. Não instala nada que leia o teclado.
    public static void Begin(TextWriter w, bool mouse, int key) {
      stopKey = key == 0 ? 0x1B : key;
      int mine;
      lock (gate) { GetCursorPos(out expected); stopped = false; GetAsyncKeyState(stopKey); active = true; real = mouse; log = w; mine = ++round; }
      var t = new Thread(() => {
        Dpi();
        while (true) {
          string why = null; int ox = 0, oy = 0;
          lock (gate) {
            if (!active || round != mine) return;
            PT p; GetCursorPos(out p);
            if (real && (Math.Abs(p.x - expected.x) > 8 || Math.Abs(p.y - expected.y) > 8)) { why = "mouse"; ox = p.x - expected.x; oy = p.y - expected.y; }
            else if (!injecting && GetAsyncKeyState(stopKey) != 0) why = "esc";
            if (why != null) { stopped = true; active = false; }
          }
          if (why != null) log.WriteLine("{\"event\":\"stopped\",\"why\":\"" + why + "\",\"dx\":" + ox + ",\"dy\":" + oy + "}");
          Thread.Sleep(12);
        }
      });
      // Um toque rápido no Esc também conta, e o vigia passa à frente quando o PC está ocupado.
      t.Priority = ThreadPriority.Highest; t.IsBackground = true; t.Start();
    }
    public static void End() { lock (gate) active = false; }
    static void Check() { if (stopped || !active || !real) throw new Exception("stopped"); }

    static bool Elevated(int pid) {
      IntPtr p = OpenProcess(0x1000, false, (uint)pid), t; if (p == IntPtr.Zero) return true;
      try { if (!OpenProcessToken(p, 8, out t)) return true; int v, r; bool ok = GetTokenInformation(t, 20, out v, 4, out r); CloseHandle(t); return !ok || v != 0; } finally { CloseHandle(p); }
    }
    static RC Rect(IntPtr h) { RC r; DwmGetWindowAttribute(h, 9, out r, 16); return r; }
    // A janela que a pessoa está a usar: a mais à frente que não seja do OpenSkydive.
    // Só a traz para a frente quando vai usar o rato verdadeiro.
    public static Target Front(int[] own, int only, long hwnd, bool activate) {
      foreach (var w in Windows.List()) {
        if (w.minimized || Array.IndexOf(own, w.pid) >= 0 || w.process.ToLower() == "openskydive" || (only != 0 && w.pid != only) || (hwnd != 0 && w.hwnd != hwnd)) continue;
        bool up = Elevated(w.pid);
        if (activate && !up && GetForegroundWindow().ToInt64() != w.hwnd) {
          Windows.Act(w.hwnd, w.pid, "show");
          for (int i = 0; i < 20 && GetForegroundWindow().ToInt64() != w.hwnd; i++) Thread.Sleep(25);
          if (GetForegroundWindow().ToInt64() != w.hwnd) throw new Exception("notfront");
        }
        var r = Rect(new IntPtr(w.hwnd));
        return new Target { hwnd = w.hwnd, pid = w.pid, title = w.title, process = w.process, elevated = up, x = r.l, y = r.t, w = r.r - r.l, h = r.b - r.t };
      }
      return null;
    }
    static void SameFront(long hwnd, int pid) {
      var f = GetForegroundWindow(); uint p; GetWindowThreadProcessId(f, out p);
      if (f.ToInt64() != hwnd && p != pid) throw new Exception("notfront");
    }

    /* ---------- programas, sem rato nem teclado verdadeiros ---------- */
    static readonly List<AutomationElement> refs = new List<AutomationElement>();
    static AutomationElement field; // onde vai escrever: não precisa de ter o cursor da pessoa
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint ms, out IntPtr r);
    static T Pat<T>(AutomationElement e, AutomationPattern p) where T : class { object o; return e.TryGetCurrentPattern(p, out o) ? o as T : null; }
    static AutomationElement Same(int i, string name) {
      if (i < 0 || i >= refs.Count) throw new Exception("changed");
      try { var e = refs[i]; if ((e.Current.Name ?? "") != name || !e.Current.IsEnabled) throw new Exception("changed"); return e; } catch (ElementNotAvailableException) { throw new Exception("changed"); }
    }
    // Uma ação pode ficar presa enquanto o programa mostra uma janela: espera pouco e segue.
    static void Run(Action a) {
      Exception bad = null; var t = new Thread(() => { try { a(); } catch (Exception e) { bad = e; } }); t.IsBackground = true; t.SetApartmentState(ApartmentState.MTA); t.Start();
      if (t.Join(2500) && bad != null) throw bad;
    }
    public static string Invoke(int i, string name, bool twice) {
      var e = Same(i, name); var t = e.Current.ControlType;
      if (t == ControlType.Edit || t == ControlType.Document) { field = e; return "field"; }
      var inv = Pat<InvokePattern>(e, InvokePattern.Pattern); var sel = Pat<SelectionItemPattern>(e, SelectionItemPattern.Pattern);
      var tog = Pat<TogglePattern>(e, TogglePattern.Pattern); var exp = Pat<ExpandCollapsePattern>(e, ExpandCollapsePattern.Pattern);
      if (twice) { if (inv == null) return "unsupported"; Run(inv.Invoke); return "done"; }
      if (sel != null) Run(sel.Select);
      else if (tog != null) Run(tog.Toggle);
      else if (inv != null) Run(inv.Invoke);
      else if (exp != null) Run(() => { if (exp.Current.ExpandCollapseState == ExpandCollapseState.Expanded) exp.Collapse(); else exp.Expand(); });
      else return "unsupported";
      return "done";
    }
    // O campo escolhido por voz; senão, aquele onde a pessoa tem o cursor, se for desta janela.
    public static Focus Field(int pid) {
      try { if (field != null && field.Current.ProcessId == pid) return Describe(field); } catch { }
      field = null;
      try { var e = AutomationElement.FocusedElement; if (e.Current.ProcessId == pid) { var d = Describe(e); if (d.editable) field = e; return d; } } catch { }
      return new Focus { name = "", type = "" };
    }
    public static void Forget() { field = null; }
    public static void FocusField() { if (field != null) field.SetFocus(); }
    public static string Write(string text) {
      if (field == null || field.Current.IsPassword) throw new Exception("changed");
      string cls = field.Current.ClassName ?? ""; var h = new IntPtr(field.Current.NativeWindowHandle); IntPtr r;
      var v = Pat<ValuePattern>(field, ValuePattern.Pattern);
      if (v != null && v.Current.IsReadOnly) return "unsupported";
      // Caixas de texto do Windows: insere no cursor delas, e o Ctrl+Z continua a funcionar.
      if (h != IntPtr.Zero && cls.ToLower().Contains("edit")) return SendMessageTimeout(h, 0xC2, new IntPtr(1), text.Replace("\n", "\r\n"), 2, 2000, out r) != IntPtr.Zero ? "done" : "unsupported";
      if (v == null) return "unsupported";
      v.SetValue(v.Current.Value + text); return "done";
    }
    public static string[] Edit(string what) {
      if (field == null || field.Current.IsPassword) throw new Exception("changed");
      var v = Pat<ValuePattern>(field, ValuePattern.Pattern); var t = Pat<TextPattern>(field, TextPattern.Pattern);
      if (what == "delete_last_word") {
        var box = new IntPtr(field.Current.NativeWindowHandle); IntPtr n;
        if (box != IntPtr.Zero && t != null && (field.Current.ClassName ?? "").ToLower().Contains("edit") && (v == null || !v.Current.IsReadOnly)) { // a palavra antes do cursor da caixa
          var sel = t.GetSelection(); if (sel.Length == 0) return new[] { "unsupported" };
          sel[0].MoveEndpointByRange(System.Windows.Automation.Text.TextPatternRangeEndpoint.Start, sel[0], System.Windows.Automation.Text.TextPatternRangeEndpoint.End);
          bool any = false; for (int k = 0; k < 4 && sel[0].GetText(200).Trim() == "" && sel[0].MoveEndpointByUnit(System.Windows.Automation.Text.TextPatternRangeEndpoint.Start, System.Windows.Automation.Text.TextUnit.Word, -1) != 0; k++) any = true; // o espaço conta como palavra: segue até à palavra
          if (any) { sel[0].Select(); SendMessageTimeout(box, 0xC2, new IntPtr(1), "", 2, 1000, out n); }
          return new[] { "done" };
        }
        if (v == null || v.Current.IsReadOnly) return new[] { "unsupported" };
        v.SetValue(System.Text.RegularExpressions.Regex.Replace(v.Current.Value, @"\S+\s*$", "")); return new[] { "done" };
      }
      if (t == null) return new[] { "unsupported" };
      if (what == "select_all") { t.DocumentRange.Select(); return new[] { "done" }; }
      if (what == "copy") { var s = t.GetSelection(); var c = s.Length > 0 ? s[0].GetText(1000000) : ""; return c == "" ? new[] { "empty" } : new[] { "done", c }; }
      return new[] { "unsupported" };
    }
    public static string ScrollUi(long hwnd, string dir, string amount) {
      bool side = dir == "left" || dir == "right", fwd = dir == "down" || dir == "right"; ScrollPattern best = null; double area = 0;
      foreach (AutomationElement e in AutomationElement.FromHandle(new IntPtr(hwnd)).FindAll(TreeScope.Subtree, new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty, true))) {
        try { var p = Pat<ScrollPattern>(e, ScrollPattern.Pattern); var r = e.Current.BoundingRectangle; if (p == null || r.IsEmpty || !(side ? p.Current.HorizontallyScrollable : p.Current.VerticallyScrollable)) continue; if (r.Width * r.Height > area) { area = r.Width * r.Height; best = p; } } catch { }
      }
      if (best == null) return "unsupported";
      if (amount == "end") { double to = fwd ? 100 : 0; best.SetScrollPercent(side ? to : -1, side ? -1 : to); return "done"; }
      var a = amount == "little" ? (fwd ? ScrollAmount.SmallIncrement : ScrollAmount.SmallDecrement) : (fwd ? ScrollAmount.LargeIncrement : ScrollAmount.LargeDecrement);
      for (int i = 0; i < (amount == "little" ? 3 : 1); i++) { if (side) best.ScrollHorizontal(a); else best.ScrollVertical(a); }
      return "done";
    }
    [DllImport("user32.dll")] static extern bool LockSetForegroundWindow(uint c);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    static volatile int guard;
    // Um evento vazio: não mexe o rato nem carrega em nada, só dá ao ajudante o direito de decidir quem fica à frente.
    static void Entitle() { SendInput(1, new[] { new IN { type = 0 } }, Marshal.SizeOf(typeof(IN))); }
    static bool Mine(int root, IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p == root; }
    // Durante uns momentos, o Chrome do OpenSkydive não pode tirar a pessoa da janela onde está.
    public static bool Hold(int root, int ms) {
      var was = GetForegroundWindow(); int mine = ++guard;
      if (was == IntPtr.Zero || Mine(root, was)) return false; // já estava à frente porque a pessoa quis
      LockSetForegroundWindow(2); Entitle(); bool locked = LockSetForegroundWindow(1);
      var t = new Thread(() => {
        var end = DateTime.UtcNow.AddMilliseconds(ms);
        while (DateTime.UtcNow < end && guard == mine) {
          var now = GetForegroundWindow();
          // Só devolve se ninguém clicou: um clique no Chrome é da pessoa.
          if ((GetAsyncKeyState(1) & 0x8000) != 0) break;
          if (Mine(root, now)) { LockSetForegroundWindow(2); Entitle(); SetForegroundWindow(was); LockSetForegroundWindow(1); }
          Thread.Sleep(4);
        }
        LockSetForegroundWindow(2);
      });
      t.Priority = ThreadPriority.Highest; t.IsBackground = true; t.Start();
      return locked;
    }
    // Deixa de o segurar atrás: a pessoa escolheu que se use o rato dela, e para isso tem de vir à frente.
    public static void Release() { guard++; LockSetForegroundWindow(2); }
    // Mostra uma aba do Chrome do OpenSkydive sem o trazer para a frente. A aba nova é sempre a última.
    public static bool LastTab(int pid) {
      foreach (var w in Windows.List()) {
        if (w.pid != pid) continue;
        var tabs = AutomationElement.FromHandle(new IntPtr(w.hwnd)).FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem));
        for (int i = tabs.Count - 1; i >= 0; i--) { var s = Pat<SelectionItemPattern>(tabs[i], SelectionItemPattern.Pattern); if (s != null) { s.Select(); return true; } }
      }
      return false;
    }

    // all: também o que o programa dá como escondido, para janelas tapadas por outras.
    public static El[] Elements(long hwnd, bool all) {
      var kinds = new[] { ControlType.Button, ControlType.Hyperlink, ControlType.Edit, ControlType.Document, ControlType.ListItem, ControlType.TabItem, ControlType.MenuItem, ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox, ControlType.TreeItem, ControlType.SplitButton, ControlType.DataItem };
      var any = new List<Condition>(); foreach (var k in kinds) any.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, k));
      any.Add(new PropertyCondition(AutomationElement.IsInvokePatternAvailableProperty, true));
      var cond = new AndCondition(all ? Condition.TrueCondition : new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new PropertyCondition(AutomationElement.IsEnabledProperty, true), new OrCondition(any.ToArray()));
      var cache = new CacheRequest(); foreach (var p in new[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty, AutomationElement.FrameworkIdProperty, ValuePattern.ValueProperty, ValuePattern.IsReadOnlyProperty }) cache.Add(p);
      var win = Rect(new IntPtr(hwnd)); var list = new List<El>(); refs.Clear(); var seen = new HashSet<string>();
      using (cache.Activate()) {
        foreach (AutomationElement e in AutomationElement.FromHandle(new IntPtr(hwnd)).FindAll(TreeScope.Descendants, cond)) {
          var r = e.Cached.BoundingRectangle; if (r.IsEmpty || r.Width < 4 || r.Height < 4) continue;
          int cx = (int)(r.X + r.Width / 2), cy = (int)(r.Y + r.Height / 2);
          if (cx < win.l || cx >= win.r || cy < win.t || cy >= win.b) continue;
          string type = e.Cached.ControlType.ProgrammaticName.Replace("ControlType.", ""), name = e.Cached.Name ?? "";
          // Áreas de texto grandes, como a do Bloco de Notas; não as páginas dos browsers nem textos só de leitura.
          if (type == "Document" && (e.Cached.FrameworkId == "Chrome" || true.Equals(e.GetCachedPropertyValue(ValuePattern.IsReadOnlyProperty, true)))) continue;
          if (!seen.Add((int)r.X + "," + (int)r.Y + "," + (int)r.Width + "," + (int)r.Height)) continue;
          string url = ""; if (type == "Hyperlink") { var v = e.GetCachedPropertyValue(ValuePattern.ValueProperty, true) as string; if (v != null) url = v; }
          list.Add(new El { i = refs.Count, name = name, type = type, url = url, x = (int)r.X, y = (int)r.Y, w = (int)r.Width, h = (int)r.Height, password = e.Cached.IsPassword }); refs.Add(e);
          if (list.Count >= 400) break;
        }
      }
      return list.ToArray();
    }
    delegate bool ChildProc(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, ChildProc f, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint ms, out IntPtr r);
    // Browsers e apps Electron às vezes só mostram os menus: pede a página diretamente, como faz um leitor de ecrã.
    public static string Wake(long hwnd, int way) {
      var pages = new List<IntPtr>(); bool web = false;
      Action<IntPtr> see = h => { var b = new StringBuilder(64); GetClassName(h, b, 64); var c = b.ToString(); if (c.StartsWith("Chrome_") || c.StartsWith("Mozilla")) web = true; if (c == "Chrome_RenderWidgetHostHWND") pages.Add(h); };
      see(new IntPtr(hwnd));
      EnumChildWindows(new IntPtr(hwnd), (h, p) => { see(h); return true; }, IntPtr.Zero);
      foreach (var h in pages) {
        IntPtr r;
        if (way == 0) SendMessageTimeout(h, 0x3D, IntPtr.Zero, new IntPtr(-4), 2, 500, out r);
        else if (way == 1) { try { var e = AutomationElement.FromHandle(h); var n = e.Current.Name; e.FindFirst(TreeScope.Children, Condition.TrueCondition); } catch { } }
      }
      if (way == 2) { var w = Rect(new IntPtr(hwnd)); try { var n = AutomationElement.FromPoint(new System.Windows.Point((w.l + w.r) / 2, (w.t + w.b) / 2)).Current.Name; } catch { } }
      return web ? way + ":" + pages.Count : "none";
    }
    static Focus Describe(AutomationElement e) {
      var t = e.Current.ControlType; object v;
      bool edit = t == ControlType.Edit || t == ControlType.Document || t == ControlType.ComboBox || (e.TryGetCurrentPattern(ValuePattern.Pattern, out v) && !((ValuePattern)v).Current.IsReadOnly);
      return new Focus { known = true, password = e.Current.IsPassword, name = e.Current.Name ?? "", type = t.ProgrammaticName.Replace("ControlType.", ""), editable = edit };
    }
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
    [StructLayout(LayoutKind.Sequential)] struct WR { public int l, t, r, b; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out WR r);
    static readonly Dictionary<long, IntPtr> above = new Dictionary<long, IntPtr>();
    // Uma página totalmente tapada não se deixa ler: levanta a janela por um instante, sem lhe dar o foco, e depois volta a pô-la no sítio.
    public static bool Peek(long hwnd, bool on) {
      var h = new IntPtr(hwnd); const uint still = 0x13 | 0x200; // sem mudar tamanho, posição, foco ou dono
      if (on) {
        above[hwnd] = GetWindow(h, 3); bool ok = SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, still);
        // O Chromium só volta a ver se está tapado quando alguma janela muda de sítio: 1 pixel, e de volta.
        WR w; GetWindowRect(h, out w); SetWindowPos(h, IntPtr.Zero, w.l + 1, w.t, 0, 0, 0x15); Thread.Sleep(30); SetWindowPos(h, IntPtr.Zero, w.l, w.t, 0, 0, 0x15);
        return ok;
      }
      SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, still);
      IntPtr up; if (above.TryGetValue(hwnd, out up) && up != IntPtr.Zero) SetWindowPos(h, up, 0, 0, 0, 0, still);
      above.Remove(hwnd); return true;
    }
    public static Focus Focused() { try { return Describe(AutomationElement.FocusedElement); } catch { return new Focus { name = "", type = "" }; } }
    public static Focus At() { try { PT p; GetCursorPos(out p); return Describe(AutomationElement.FromPoint(new System.Windows.Point(p.x, p.y))); } catch { return new Focus { name = "", type = "" }; } }

    static void Put(int x, int y) { lock (gate) { Check(); SetCursorPos(x, y); GetCursorPos(out expected); } }
    static void Glide(int x, int y) {
      PT a; GetCursorPos(out a); int n = Math.Max(6, Math.Min(28, (int)(Math.Sqrt(Math.Pow(x - a.x, 2) + Math.Pow(y - a.y, 2)) / 30)));
      for (int i = 1; i <= n; i++) { double t = (double)i / n; t = t * t * (3 - 2 * t); Put((int)(a.x + (x - a.x) * t), (int)(a.y + (y - a.y) * t)); Thread.Sleep(10); }
    }
    static void Mouse(uint flags, int data) { Check(); if (SendInput(1, new[] { new IN { type = 0, u = new U { m = new MI { flags = flags, data = data } } } }, Marshal.SizeOf(typeof(IN))) != 1) throw new Exception("blocked"); }
    static void Over(int pid) { PT p; GetCursorPos(out p); uint q; GetWindowThreadProcessId(GetAncestor(WindowFromPoint(p), 2), out q); if (q != pid) throw new Exception("covered"); }
    public static void Click(int x, int y, bool move, string button, int count, long hwnd, int pid) {
      SameFront(hwnd, pid); if (move) { Glide(x, y); Thread.Sleep(60); }
      Over(pid);
      bool right = (button == "right") != (GetSystemMetrics(23) != 0);
      for (int i = 0; i < count; i++) { Mouse(right ? 8u : 2u, 0); Mouse(right ? 0x10u : 4u, 0); Thread.Sleep(40); }
    }
    public static void Move(int dx, int dy) { PT p; GetCursorPos(out p); Glide(p.x + dx, p.y + dy); } // com vários ecrãs há posições negativas; o Windows não deixa sair deles
    public static void Scroll(int notches, bool sideways, Target t) {
      SameFront(t.hwnd, t.pid); PT p; GetCursorPos(out p);
      if (p.x < t.x || p.x >= t.x + t.w || p.y < t.y || p.y >= t.y + t.h) Glide(t.x + t.w / 2, t.y + t.h / 2);
      Over(t.pid);
      for (int i = 0; i < Math.Abs(notches); i++) { Mouse(sideways ? 0x1000u : 0x800u, notches > 0 ? 120 : -120); Thread.Sleep(25); }
    }
    static void Send(List<IN> l) { Check(); if (SendInput((uint)l.Count, l.ToArray(), Marshal.SizeOf(typeof(IN))) != l.Count) throw new Exception("blocked"); }
    static IN Key(ushort vk, ushort scan, uint flags) { return new IN { type = 1, u = new U { k = new KI { vk = vk, scan = scan, flags = flags } } }; }
    public static void Type(string text, long hwnd, int pid) {
      int n = 0;
      foreach (char c in text) {
        if (n++ % 8 == 0) SameFront(hwnd, pid);
        // Mudar de linha com Shift+Enter: só Enter enviava a mensagem em muitas apps.
        if (c == '\n') Send(new List<IN> { Key(0x10, 0, 0), Key(0x0D, 0, 0), Key(0x0D, 0, 2), Key(0x10, 0, 2) });
        else Send(new List<IN> { Key(0, c, 4), Key(0, c, 6) });
        Thread.Sleep(6);
      }
    }
    // Cada combinação vai num só envio: nunca fica uma tecla presa se for interrompida.
    public static void Press(int[] vks, int times, long hwnd, int pid) {
      for (int i = 0; i < times; i++) {
        SameFront(hwnd, pid);
        var l = new List<IN>();
        foreach (int v in vks) l.Add(Key((ushort)v, 0, Ext(v)));
        for (int j = vks.Length - 1; j >= 0; j--) l.Add(Key((ushort)vks[j], 0, 2 | Ext(vks[j])));
        lock (gate) injecting = true;
        try { Send(l); Thread.Sleep(40); } finally { lock (gate) { GetAsyncKeyState(0x1B); injecting = false; } }
      }
    }
    static uint Ext(int v) { return (v >= 0x21 && v <= 0x28) || v == 0x2E ? 1u : 0u; }
    public static string Shot(Target t) {
      double k = Math.Min(1, 1400.0 / Math.Max(t.w, t.h));
      using (var b = new System.Drawing.Bitmap(t.w, t.h)) {
        using (var g = System.Drawing.Graphics.FromImage(b)) g.CopyFromScreen(t.x, t.y, 0, 0, b.Size);
        using (var s = new System.Drawing.Bitmap(b, Math.Max(1, (int)(t.w * k)), Math.Max(1, (int)(t.h * k)))) using (var m = new MemoryStream()) { s.Save(m, System.Drawing.Imaging.ImageFormat.Jpeg); return Convert.ToBase64String(m.ToArray()); }
      }
    }
  }
}
