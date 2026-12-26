using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
namespace Sky {
  public class Win { public long hwnd; public int pid; public string title, process, path, aumid; public bool minimized, hung, front; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore { int GetCount(out uint c); int GetAt(uint i, out PKey k); [PreserveSig] int GetValue(ref PKey k, out PVar v); int SetValue(ref PKey k, ref PVar v); int Commit(); }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PKey { public Guid id; public uint pid; }
  [StructLayout(LayoutKind.Explicit, Size = 24)] struct PVar { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
  public static class Windows {
    delegate bool Proc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(Proc p, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetLong(IntPtr h, int i);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int c);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, out IPropertyStore s);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern IntPtr ShellExecute(IntPtr h, string op, string file, string args, string dir, int show);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PVar v);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref int n);

    static string PathOf(uint pid) {
      IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return "";
      var s = new StringBuilder(1024); int n = s.Capacity; bool ok = QueryFullProcessImageName(h, 0, s, ref n); CloseHandle(h); return ok ? s.ToString() : "";
    }
    static string AumidOf(IntPtr h) {
      try {
        var iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); IPropertyStore s;
        if (SHGetPropertyStoreForWindow(h, ref iid, out s) != 0) return "";
        var k = new PKey { id = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 }; PVar v;
        string r = s.GetValue(ref k, out v) == 0 && v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; PropVariantClear(ref v); Marshal.ReleaseComObject(s); return r ?? "";
      } catch { return ""; }
    }
    // As janelas que o Windows mostra no Alt+Tab, da que está mais à frente para a mais atrás.
    public static Win[] List() {
      var list = new List<Win>();
      EnumWindows((h, l) => {
        if (!IsWindowVisible(h)) return true;
        long ex = GetLong(h, -20).ToInt64();
        if ((ex & 0x80) != 0 || (GetWindow(h, 4) != IntPtr.Zero && (ex & 0x40000) == 0)) return true;
        int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
        var t = new StringBuilder(300); GetWindowText(h, t, 300); if (t.Length == 0) return true;
        var c = new StringBuilder(100); GetClassName(h, c, 100); if (c.ToString() == "Progman" || c.ToString() == "WorkerW" || c.ToString() == "Shell_TrayWnd") return true;
        uint pid; GetWindowThreadProcessId(h, out pid); string p = PathOf(pid);
        list.Add(new Win { hwnd = h.ToInt64(), pid = (int)pid, title = t.ToString(), path = p, process = System.IO.Path.GetFileNameWithoutExtension(p), aumid = AumidOf(h), minimized = IsIconic(h), hung = IsHungAppWindow(h), front = h == GetForegroundWindow() });
        return true;
      }, IntPtr.Zero);
      return list.ToArray();
    }
    public static bool Act(long hwnd, int pid, string action) {
      var h = new IntPtr(hwnd); uint now;
      if (!IsWindow(h)) return false;
      GetWindowThreadProcessId(h, out now); if (now != pid) return false; // o número da janela já é de outro programa
      if (action == "close") return PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero);
      if (action == "minimize") { ShowWindowAsync(h, 6); return true; }
      if (action == "show") {
        if (IsIconic(h)) ShowWindowAsync(h, 9);
        // O Windows só deixa trazer uma janela para a frente a quem teve a última entrada do teclado: tecla sem função.
        keybd_event(0xE8, 0, 0, UIntPtr.Zero); keybd_event(0xE8, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(h); return true;
      }
      return false;
    }
    public static bool OpenMinimized(string file) { return ShellExecute(IntPtr.Zero, null, file, null, null, 7).ToInt64() > 32; }
  }
}
