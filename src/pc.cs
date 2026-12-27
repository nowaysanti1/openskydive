// Som (geral e por programa), brilho, bloquear e suspender. Só faz o que lhe é pedido, uma vez.
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
namespace Sky {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class PcEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IPcCollection all); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IPcDevice d); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IPcDevice d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcDevice { [PreserveSig] int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcSessions { int A(); int B(); [PreserveSig] int GetSessionEnumerator(out IPcSessionList e); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcSessionList { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcSession { [PreserveSig] int GetState(out int s); int B(); int C(); int D(); int E(); int F(); int G(); int H(); int I(); int J(); int K(); [PreserveSig] int GetProcessId(out uint pid); }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcAppVolume { [PreserveSig] int SetMasterVolume(float v, ref Guid ctx); [PreserveSig] int GetMasterVolume(out float v); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPcVolume { int A(); int B(); int C(); int D(); [PreserveSig] int SetMasterVolumeLevelScalar(float v, ref Guid ctx); int F(); [PreserveSig] int GetMasterVolumeLevelScalar(out float v); int H(); int I(); int J(); int K(); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }

  public static class Pc {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE { public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int pri; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Screen { public IntPtr handle; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string name; }
    delegate bool EachMonitor(IntPtr m, IntPtr dc, IntPtr r, IntPtr data);
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")] static extern bool First(IntPtr h, ref PE e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")] static extern bool Next(IntPtr h, ref PE e);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, EachMonitor f, IntPtr data);
    [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr m, out uint n);
    [DllImport("dxva2.dll", CharSet = CharSet.Unicode)] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr m, uint n, [Out] Screen[] all);
    [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr h, out uint min, out uint now, out uint max);
    [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr h, uint v);
    [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitor(IntPtr h);
    [DllImport("user32.dll", SetLastError = true)] static extern bool LockWorkStation();
    [DllImport("powrprof.dll", SetLastError = true)] static extern bool SetSuspendState(bool hibernate, bool force, bool noWake);
    static Guid none = Guid.Empty;
    static void Free(object o) { if (o != null) Marshal.ReleaseComObject(o); }
    static float Goal(float now, int level, int change) { float v = level >= 0 ? level / 100f : now + change / 100f; return Math.Max(0f, Math.Min(1f, v)); }

    // level -1: não mexe no nível a não ser por change. mute: -1 não mexe, 0 com som, 1 sem som. Devolve o nível final (0 a 100), ou -1 sem saída de som.
    public static int Volume(int level, int change, int mute) {
      var en = (IPcEnumerator)new PcEnumerator(); IPcDevice d; object o = null;
      if (en.GetDefaultAudioEndpoint(0, 1, out d) != 0) return -1;
      try {
        var id = typeof(IPcVolume).GUID; if (d.Activate(ref id, 23, IntPtr.Zero, out o) != 0) return -1;
        var v = (IPcVolume)o; float now; v.GetMasterVolumeLevelScalar(out now);
        if (level >= 0 || change != 0) { now = Goal(now, level, change); v.SetMasterVolumeLevelScalar(now, ref none); }
        if (mute >= 0) v.SetMute(mute == 1, ref none);
        return (int)Math.Round(now * 100);
      } finally { Free(o); Free(d); Free(en); }
    }
    // names: nomes de processo. Conta também os filhos, porque muitas apps tocam a partir de outro processo. -1: esse programa não tem som aberto.
    public static int AppVolume(string[] names, int level, int change, int mute) {
      var want = new HashSet<string>(names, StringComparer.OrdinalIgnoreCase); var tree = new Dictionary<uint, KeyValuePair<uint, string>>();
      IntPtr h = CreateToolhelp32Snapshot(2, 0); PE e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
      for (bool ok = First(h, ref e); ok; ok = Next(h, ref e)) tree[e.pid] = new KeyValuePair<uint, string>(e.parent, e.exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? e.exe.Substring(0, e.exe.Length - 4) : e.exe);
      CloseHandle(h);
      int result = -1, n; var en = (IPcEnumerator)new PcEnumerator(); IPcCollection all;
      if (en.EnumAudioEndpoints(0, 1, out all) != 0) return -1;
      all.GetCount(out n);
      for (int i = 0; i < n; i++) {
        IPcDevice d; object o = null; IPcSessionList list = null; if (all.Item(i, out d) != 0) continue;
        var id = typeof(IPcSessions).GUID;
        if (d.Activate(ref id, 23, IntPtr.Zero, out o) == 0 && ((IPcSessions)o).GetSessionEnumerator(out list) == 0) {
          int c; list.GetCount(out c);
          for (int j = 0; j < c; j++) {
            object s; uint pid; if (list.GetSession(j, out s) != 0) continue;
            ((IPcSession)s).GetProcessId(out pid);
            bool hit = false; KeyValuePair<uint, string> p; uint at = pid;
            for (int k = 0; k < 5 && !hit && at > 4 && tree.TryGetValue(at, out p) && !p.Value.Equals("explorer", StringComparison.OrdinalIgnoreCase); k++) { hit = want.Contains(p.Value); at = p.Key; }
            if (hit) {
              var v = (IPcAppVolume)s; float now; v.GetMasterVolume(out now);
              if (level >= 0 || change != 0) { now = Goal(now, level, change); v.SetMasterVolume(now, ref none); }
              if (mute >= 0) v.SetMute(mute == 1, ref none);
              result = Math.Max(result, (int)Math.Round(now * 100));
            }
            Free(s);
          }
        }
        Free(list); Free(o); Free(d);
      }
      Free(all); Free(en); return result;
    }
    // Monitores externos (DDC/CI). -1: nenhum deixa mudar o brilho.
    public static int Brightness(int level, int change) {
      int result = -1;
      EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, IntPtr r, IntPtr data) {
        uint n; if (!GetNumberOfPhysicalMonitorsFromHMONITOR(m, out n) || n == 0) return true;
        var all = new Screen[n]; if (!GetPhysicalMonitorsFromHMONITOR(m, n, all)) return true;
        foreach (var s in all) {
          uint min, now, max;
          if (GetMonitorBrightness(s.handle, out min, out now, out max) && max > min) {
            float at = Goal((now - min) / (float)(max - min), level, change); bool ok = true;
            if (level >= 0 || change != 0) ok = SetMonitorBrightness(s.handle, min + (uint)Math.Round(at * (max - min)));
            if (ok) result = (int)Math.Round(at * 100);
          }
          DestroyPhysicalMonitor(s.handle);
        }
        return true;
      }, IntPtr.Zero);
      return result;
    }
    public static bool Lock() { return LockWorkStation(); }
    public static bool Suspend() { return SetSuspendState(false, false, false); }
  }
}
