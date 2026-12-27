// Como está o PC agora: processador, memória, disco e os programas mais pesados. Só lê; não fecha nem muda nada.
using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Linq; using System.Runtime.InteropServices; using System.Text; using System.Threading;
namespace Sky {
  public static class Status {
    [StructLayout(LayoutKind.Sequential)] struct Mem { public uint size, load; public ulong total, free, pageTotal, pageFree, virtTotal, virtFree, ext; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Disk { public long read, written, readTime, writeTime, idle; public uint reads, writes, queue, split; public long now; public uint number; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 8)] public string manager; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref Mem m);
    [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr template);
    [DllImport("kernel32.dll")] static extern bool DeviceIoControl(IntPtr h, uint code, IntPtr i, uint iSize, out Disk o, uint oSize, out uint got, IntPtr ov);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint f, StringBuilder s, ref int n);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    static bool ReadDisk(string drive, out Disk d) {
      d = new Disk(); uint got; IntPtr h = CreateFileW(@"\\.\" + drive.TrimEnd('\\'), 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); // sem pedir acesso ao conteúdo
      if (h == new IntPtr(-1)) return false;
      try { return DeviceIoControl(h, 0x70020, IntPtr.Zero, 0, out d, (uint)Marshal.SizeOf(typeof(Disk)), out got, IntPtr.Zero); } finally { CloseHandle(h); }
    }
    static Dictionary<int, double> Times() {
      var t = new Dictionary<int, double>();
      foreach (var p in Process.GetProcesses()) { try { t[p.Id] = p.TotalProcessorTime.TotalMilliseconds; } catch { } p.Dispose(); } // os protegidos não deixam ler
      return t;
    }
    static string Label(int pid) {
      IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return "";
      try { int n = 1024; var s = new StringBuilder(n); return QueryFullProcessImageNameW(h, 0, s, ref n) ? (FileVersionInfo.GetVersionInfo(s.ToString()).FileDescription ?? "").Trim() : ""; } catch { return ""; } finally { CloseHandle(h); }
    }
    public static object Measure(int ms) {
      string drive = Path.GetPathRoot(Environment.SystemDirectory); long i0, k0, u0, i1, k1, u1; Disk d0, d1;
      bool disk = ReadDisk(drive, out d0); var before = Times(); GetSystemTimes(out i0, out k0, out u0); var clock = Stopwatch.StartNew();
      Thread.Sleep(ms);
      GetSystemTimes(out i1, out k1, out u1); double span = clock.Elapsed.TotalMilliseconds * Environment.ProcessorCount; disk = ReadDisk(drive, out d1) && disk;
      var cpu = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase); var mem = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase); var big = new Dictionary<string, KeyValuePair<int, long>>(StringComparer.OrdinalIgnoreCase);
      foreach (var p in Process.GetProcesses()) {
        try {
          if (p.Id <= 4) continue; string n = p.ProcessName; long m = Math.Min(p.WorkingSet64, p.PrivateMemorySize64); double c = 0, b;
          try { if (before.TryGetValue(p.Id, out b)) c = Math.Max(0, p.TotalProcessorTime.TotalMilliseconds - b); } catch { }
          double x; long y; cpu.TryGetValue(n, out x); mem.TryGetValue(n, out y); cpu[n] = x + c; mem[n] = y + m;
          KeyValuePair<int, long> t; if (!big.TryGetValue(n, out t) || t.Value < m) big[n] = new KeyValuePair<int, long>(p.Id, m);
        } catch { } finally { p.Dispose(); }
      }
      var names = mem.OrderByDescending(x => x.Value).Take(8).Select(x => x.Key).Union(cpu.OrderByDescending(x => x.Value).Take(5).Select(x => x.Key)).ToArray();
      var mm = new Mem(); mm.size = (uint)Marshal.SizeOf(typeof(Mem)); GlobalMemoryStatusEx(ref mm); var di = new DriveInfo(drive); double all = (k1 - k0) + (u1 - u0);
      return new Dictionary<string, object> { { "cpu", all > 0 ? Math.Round(100 * (1 - (i1 - i0) / all)) : 0 }, { "total", (double)mm.total }, { "free", (double)mm.free }, { "hours", Math.Round(GetTickCount64() / 3600000.0) },
        { "busy", disk && d1.now > d0.now ? Math.Round(100 * Math.Max(0, Math.Min(1, 1 - (d1.idle - d0.idle) / (double)(d1.now - d0.now)))) : -1 }, { "drive", drive.TrimEnd('\\') }, { "size", (double)di.TotalSize }, { "space", (double)di.AvailableFreeSpace },
        { "apps", names.Select(n => new Dictionary<string, object> { { "name", n }, { "label", Label(big[n].Key) }, { "memory", (double)mem[n] }, { "cpu", Math.Round(100 * cpu[n] / span) } }).ToArray() } };
    }
  }
}
