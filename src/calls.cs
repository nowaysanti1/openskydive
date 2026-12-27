// Diz que programas usam o microfone e quais estão a fazer som. Só vê nomes de programas e o nível do som: nunca ouve nada.
using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading;
namespace Sky {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IDeviceCollection all); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IDevice d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice { [PreserveSig] int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessionManager2 { int A(); int B(); [PreserveSig] int GetSessionEnumerator(out ISessionEnumerator e); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessionControl2 { [PreserveSig] int GetState(out int s); int B(); int C(); int D(); int E(); int F(); int G(); int H(); int I(); int J(); int K(); [PreserveSig] int GetProcessId(out uint pid); }
  [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMeter { [PreserveSig] int GetPeakValue(out float v); }

  public static class Calls {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE { public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int pri; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")] static extern bool First(IntPtr h, ref PE e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")] static extern bool Next(IntPtr h, ref PE e);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    static Dictionary<uint, KeyValuePair<uint, string>> tree = new Dictionary<uint, KeyValuePair<uint, string>>();
    static Dictionary<uint, string> chains = new Dictionary<uint, string>();
    static Thread loop; static volatile bool on, fresh; static uint self; static TextWriter output;

    static void Snapshot() {
      tree.Clear();
      IntPtr h = CreateToolhelp32Snapshot(2, 0);
      PE e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
      for (bool ok = First(h, ref e); ok; ok = Next(h, ref e)) tree[e.pid] = new KeyValuePair<uint, string>(e.parent, e.exe);
      CloseHandle(h);
    }
    // O som do WhatsApp ou do Teams sai de processos filhos: a cadeia de pais diz de que programa são. Vazia = nosso.
    static string Chain(uint pid) {
      string known; if (chains.TryGetValue(pid, out known)) return known;
      Snapshot();
      var names = new List<string>(); KeyValuePair<uint, string> p; uint at = pid;
      for (int i = 0; i < 8 && at > 4 && tree.TryGetValue(at, out p); i++) {
        if (at == self) { // nosso, ou só uma app que nos pediram para abrir?
          string me = Name(p.Value);
          if (names.TrueForAll(delegate(string x) { return x == me || x == "powershell"; })) return chains[pid] = "";
          break;
        }
        string n = Name(p.Value);
        if (n == "explorer" || n == "svchost" || n == "services" || n == "sihost" || n == "wininit") break;
        names.Add(n); at = p.Key;
      }
      return chains[pid] = string.Join("<", names.ToArray());
    }
    static string Name(string exe) { string n = exe.ToLowerInvariant().Replace("\\", "").Replace("\"", ""); return n.EndsWith(".exe") ? n.Substring(0, n.Length - 4) : n; }
    static void Free(object o) { if (o != null) Marshal.ReleaseComObject(o); }
    // Uma linha por programa: "m" = a usar o microfone, "s" = a fazer som.
    static string Look(IDeviceEnumerator en) {
      var found = new SortedDictionary<string, bool>(); var live = new HashSet<uint>();
      for (int flow = 0; flow < 2; flow++) {
        IDeviceCollection all; if (en.EnumAudioEndpoints(flow, 1, out all) != 0) continue;
        int n; all.GetCount(out n);
        for (int d = 0; d < n; d++) {
          IDevice dev; object o = null; ISessionEnumerator list = null;
          if (all.Item(d, out dev) != 0) continue;
          var id = typeof(ISessionManager2).GUID;
          if (dev.Activate(ref id, 23, IntPtr.Zero, out o) == 0 && ((ISessionManager2)o).GetSessionEnumerator(out list) == 0) {
            int c; list.GetCount(out c);
            for (int i = 0; i < c; i++) {
              object s; if (list.GetSession(i, out s) != 0) continue;
              int state; uint pid; var ctl = (ISessionControl2)s;
              if (ctl.GetState(out state) == 0 && state == 1 && ctl.GetProcessId(out pid) >= 0 && pid != 0) {
                float peak = 1; if (flow == 0) ((IMeter)s).GetPeakValue(out peak);
                live.Add(pid);
                if (peak > 0.002) { string chain = Chain(pid); if (chain != "") found[(flow == 0 ? "s " : "m ") + chain] = true; }
              }
              Free(s);
            }
          }
          Free(list); Free(o); Free(dev);
        }
        Free(all);
      }
      foreach (uint pid in new List<uint>(chains.Keys)) if (!live.Contains(pid)) chains.Remove(pid); // os números de processo repetem-se
      return string.Join("|", new List<string>(found.Keys).ToArray());
    }
    static void Run() {
      var en = (IDeviceEnumerator)new DeviceEnumerator(); string last = null; int errors = 0;
      while (on) {
        try { if (fresh) { fresh = false; last = null; } string now = Look(en); if (now != last) { output.WriteLine("{\"event\":\"audio\",\"list\":\"" + now + "\"}"); last = now; } errors = 0; }
        catch (IOException) { return; }
        catch (Exception e) { if (++errors == 5) output.WriteLine("{\"event\":\"audio\",\"error\":\"" + e.GetType().Name + "\"}"); }
        Thread.Sleep(400);
      }
    }
    public static bool Watch(bool start, int own, TextWriter w) {
      on = start; fresh = true; self = (uint)own; output = w;
      if (start && (loop == null || !loop.IsAlive)) { loop = new Thread(Run); loop.IsBackground = true; loop.SetApartmentState(ApartmentState.MTA); loop.Start(); }
      return true;
    }
  }
}
