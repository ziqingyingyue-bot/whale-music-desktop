// 鲸鱼音乐 · 桌面版启动器
// 作用：后台起本地服务（node.exe），等服务就绪后用 Edge/Chrome 的应用窗口打开界面。
// 编译：csc /target:winexe /win32icon:icon.ico /out:鲸鱼音乐.exe Launcher.cs
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Launcher
{
    static string _base;
    static string _portFile;
    static string _nodeExe;

    static string LogPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "launcher.log");
    static void Log(string m)
    {
        try { File.AppendAllText(LogPath, DateTime.Now.ToString("HH:mm:ss") + " " + m + "\r\n", Encoding.UTF8); } catch { }
    }

    [STAThread]
    static int Main(string[] args)
    {
        try { File.Delete(LogPath); } catch { }
        _base = AppDomain.CurrentDomain.BaseDirectory;
        Log("start; base=" + _base);
        _portFile = Path.Combine(_base, "port.txt");
        _nodeExe = Path.Combine(_base, "node.exe");

        try
        {
            // 1) 已有服务在跑，直接开窗口
            string port = ReadPort();
            Log("existing port=" + (port ?? "null"));
            if (port != null && IsAlive(port))
            {
                OpenWindow(port);
                return 0;
            }

            if (!File.Exists(_nodeExe))
            {
                Fail("缺少 node.exe。\n\n请重新解压整个文件夹，不要只复制其中的文件。");
                return 1;
            }
            string serverJs = Path.Combine(_base, "app", "server.js");
            if (!File.Exists(serverJs))
            {
                Fail("缺少 app\\server.js。\n\n请重新解压整个文件夹。");
                return 1;
            }

            // 2) 后台启动服务（不显示控制台窗口）
            var psi = new ProcessStartInfo(_nodeExe,
                "\"" + serverJs + "\" --port=17800 --portfile=\"" + _portFile + "\" --idle-exit=3600")
            {
                WorkingDirectory = _base,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            };
            try { var np = Process.Start(psi); Log("node started pid=" + (np == null ? 0 : np.Id)); }
            catch (Exception ex)
            {
                Fail("无法启动本地服务：\n" + ex.Message);
                return 1;
            }

            // 3) 等服务就绪（最多 30 秒）
            port = null;
            for (int i = 0; i < 150; i++)
            {
                Thread.Sleep(200);
                port = ReadPort();
                if (port != null && IsAlive(port)) break;
            }
            if (port == null || !IsAlive(port))
            {
                Fail("本地服务没能启动。\n\n请双击「诊断.bat」，把窗口里的内容发出来。");
                return 1;
            }

            OpenWindow(port);
            return 0;
        }
        catch (Exception ex)
        {
            Fail("启动失败：\n" + ex.Message);
            return 1;
        }
    }

    static string ReadPort()
    {
        try
        {
            if (!File.Exists(_portFile)) return null;
            string s = File.ReadAllText(_portFile).Trim();
            int p;
            return int.TryParse(s, out p) ? s : null;
        }
        catch { return null; }
    }

    static bool IsAlive(string port)
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
            req.Timeout = 1500;
            req.Proxy = null;
            using (var resp = (HttpWebResponse)req.GetResponse())
            {
                return (int)resp.StatusCode == 200;
            }
        }
        catch { return false; }
    }

    static string FindBrowser()
    {
        string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
        string pf = Environment.GetEnvironmentVariable("ProgramFiles");
        string lad = Environment.GetEnvironmentVariable("LocalAppData");
        string[] candidates = new string[]
        {
            Path.Combine(pf86 ?? "", @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf ?? "", @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(lad ?? "", @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf ?? "", @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(pf86 ?? "", @"Google\Chrome\Application\chrome.exe"),
        };
        foreach (var c in candidates)
        {
            try { if (c.Length > 4 && File.Exists(c)) return c; } catch { }
        }
        return null;
    }

    // 浏览器资料目录必须放在纯英文路径下，中文路径会让 Edge 起不来
    static string ProfileDir()
    {
        try
        {
            string root = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "whale-music-desktop", "browser");
            Log("ProfileDir root=" + root);
            Directory.CreateDirectory(root);
            return root;
        }
        catch (Exception ex) { Log("ProfileDir failed: " + ex.Message); return Path.Combine(_base, "browser-profile"); }
    }

    static void OpenWindow(string port)
    {
        string url = "http://127.0.0.1:" + port + "/";
        string browser = FindBrowser();
        Log("OpenWindow url=" + url + " browser=" + (browser ?? "null"));
        try
        {
            if (browser != null)
            {
                var bp = Process.Start(new ProcessStartInfo(browser,
                    "--app=" + url + " --start-maximized --user-data-dir=\"" + ProfileDir() + "\" --no-first-run --no-default-browser-check")
                { UseShellExecute = false });
                Log("edge started pid=" + (bp == null ? 0 : bp.Id));
            }
            else
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                Log("fallback to default browser");
            }
        }
        catch (Exception ex)
        {
            Log("OpenWindow exception: " + ex.Message);
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }
    }

    static void Fail(string msg)
    {
        MessageBox.Show(msg, "鲸鱼音乐", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}




