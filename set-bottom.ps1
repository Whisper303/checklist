param([long]$Hwnd = 0)
if ($Hwnd -eq 0) { exit 1 }

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class TodoBottom {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr c, IntPtr p);
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern long GetWindowLongPtr(IntPtr h, int n);
  [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] public static extern long SetWindowLongPtr(IntPtr h, int n, long v);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
  public static string Cls(IntPtr h){ var sb=new StringBuilder(256); GetClassName(h,sb,256); return sb.ToString(); }
  public static IntPtr FindProgman(){
    IntPtr found = IntPtr.Zero;
    EnumWindows((h,l)=>{ if(Cls(h)=="Progman"){ found=h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
}
'@

$hwnd = [IntPtr]$Hwnd

# If a previous experiment left this window embedded in Progman as a child, restore it to a top-level window.
if ([TodoBottom]::GetParent($hwnd) -ne [IntPtr]::Zero) {
  $r = New-Object TodoBottom+RECT
  [TodoBottom]::GetWindowRect($hwnd, [ref]$r) | Out-Null
  $st = [TodoBottom]::GetWindowLongPtr($hwnd, -16)
  $st = ($st -band (-bnot 0x40000000)) -bor 0x80000000
  [TodoBottom]::SetWindowLongPtr($hwnd, -16, $st) | Out-Null
  [TodoBottom]::SetParent($hwnd, [IntPtr]::Zero) | Out-Null
  [TodoBottom]::SetWindowPos($hwnd, [IntPtr]::Zero, $r.L, $r.T, ($r.R-$r.L), ($r.B-$r.T), 0x0014) | Out-Null
}

$progman = [TodoBottom]::FindProgman()
if ($progman -eq [IntPtr]::Zero) { exit 0 }

# 0x0013 = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE
[TodoBottom]::SetWindowPos($hwnd, $progman, 0, 0, 0, 0, 0x0013) | Out-Null
