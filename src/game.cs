// Modo Gaming: que janela está à frente e quanto gasta a própria app. Só lê: não toca no jogo, não injeta nada nem muda o registo.
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text;
namespace Sky {
  public static class Game {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)] struct Mon { public int size; public Rect all, work; public uint flags; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE { public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int prio; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfoW(IntPtr m, ref Mon i);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint f, StringBuilder s, ref int n);
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")] static extern bool First(IntPtr h, ref PE e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")] static extern bool Next(IntPtr h, ref PE e);
    // Lista de jogos que o próprio Windows mantém. Só se lê.
    public static string[] Known() {
      var l = new List<string>();
      try { using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"System\GameConfigStore\Children")) if (k != null) foreach (var n in k.GetSubKeyNames()) using (var c = k.OpenSubKey(n)) { var v = c.GetValue("MatchedExeFullPath") as string; if (!string.IsNullOrEmpty(v)) l.Add(v); } } catch { }
      return l.ToArray();
    }
    public static object Front() { return Look(GetForegroundWindow()); }
    public static object Look(IntPtr h) {
      uint pid = 0; if (h != IntPtr.Zero) GetWindowThreadProcessId(h, out pid);
      Rect r; var m = new Mon(); m.size = Marshal.SizeOf(typeof(Mon)); bool full = false; string path = ""; var c = new StringBuilder(100);
      if (pid != 0 && GetWindowRect(h, out r) && GetMonitorInfoW(MonitorFromWindow(h, 2), ref m)) full = r.l <= m.all.l && r.t <= m.all.t && r.r >= m.all.r && r.b >= m.all.b;
      GetClassName(h, c, 100); if (c.ToString() == "Progman" || c.ToString() == "WorkerW" || c.ToString() == "Shell_TrayWnd") full = false;
      if (pid != 0) { IntPtr p = OpenProcess(0x1000, false, pid); if (p != IntPtr.Zero) { var s = new StringBuilder(1024); int n = 1024; if (QueryFullProcessImageNameW(p, 0, s, ref n)) path = s.ToString(); CloseHandle(p); } }
      int st; SHQueryUserNotificationState(out st);
      return new Dictionary<string, object> { { "pid", (int)pid }, { "path", path }, { "full", full }, { "exclusive", st == 3 && full } };
    }
    // Memória e processador da app com tudo o que ela abriu: voz, IA do PC, Chrome dela e ajudantes. times: o tempo de processador de cada processo, para comparar duas leituras.
    public static object Mine(int root) {
      var tree = new List<KeyValuePair<uint, uint>>(); IntPtr h = CreateToolhelp32Snapshot(2, 0); var e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
      for (bool ok = First(h, ref e); ok; ok = Next(h, ref e)) tree.Add(new KeyValuePair<uint, uint>(e.pid, e.parent)); CloseHandle(h);
      var ids = new HashSet<uint> { (uint)root }; for (bool more = true; more;) { more = false; foreach (var x in tree) if (x.Key != 0 && ids.Contains(x.Value) && ids.Add(x.Key)) more = true; }
      double m = 0; var times = new Dictionary<string, object>();
      foreach (uint id in ids) try { using (var p = Process.GetProcessById((int)id)) { m += Math.Min(p.WorkingSet64, p.PrivateMemorySize64); times[id.ToString()] = p.TotalProcessorTime.TotalMilliseconds; } } catch { }
      return new Dictionary<string, object> { { "memory", m }, { "times", times } };
    }
  }
}
