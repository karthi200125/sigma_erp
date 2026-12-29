using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Threading;
using System.Security.Cryptography;

// The executable and its complete payload must be installed under a protected root.
// No arguments, paths or environment overrides come from Electron.
sealed class SigmaHost : ServiceBase {
#if ISOLATED_TEST
    const string NameId = "SigmaERPIsolatedCI";
#else
    const string NameId = "SigmaERPMain";
#endif
    Process worker;
    volatile bool stopping;
    readonly ManualResetEvent started = new ManualResetEvent(false);
    // LocalMachine DPAPI requires an independently protected service-only directory.
    // A lost vault must never be silently replaced over an existing store.
    static string LocalTokenDigest() {
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), NameId);
        string path = Path.Combine(dir, "local-access.dpapi");
        if (!File.Exists(path)) {
            if (Directory.GetFileSystemEntries(dir).Length != 0) throw new InvalidOperationException();
            var key = new byte[32];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(key);
            try {
                byte[] sealedKey = ProtectedData.Protect(key, null, DataProtectionScope.LocalMachine);
                using (var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                    file.Write(sealedKey, 0, sealedKey.Length);
                    file.Flush(true);
                }
            } finally { Array.Clear(key, 0, key.Length); }
        }
        byte[] token = ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.LocalMachine);
        try {
            if (token.Length != 32) throw new InvalidOperationException();
            using (var sha = SHA256.Create()) {
                var bytes = System.Text.Encoding.ASCII.GetBytes(BitConverter.ToString(token).Replace("-", "").ToLowerInvariant());
                try { return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant(); }
                finally { Array.Clear(bytes, 0, bytes.Length); }
            }
        } finally { Array.Clear(token, 0, token.Length); }
    }
    public SigmaHost() { ServiceName = NameId; AutoLog = false; CanShutdown = true; }
    public static void Main() { Run(new SigmaHost()); }
    protected override void OnStart(string[] args) {
        stopping = false;
        started.Reset();
        string root = AppDomain.CurrentDomain.BaseDirectory;
        var info = new ProcessStartInfo(Path.Combine(root, "node.exe"), "dist/service.mjs");
        info.WorkingDirectory = root;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardInput = info.RedirectStandardOutput = info.RedirectStandardError = true;
        info.EnvironmentVariables.Clear();
        info.EnvironmentVariables["SystemRoot"] = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        info.EnvironmentVariables["ProgramData"] = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
#if ISOLATED_TEST
        info.EnvironmentVariables["SIGMA_SERVICE_TEST"] = NameId;
        info.EnvironmentVariables["LOCAL_API_TOKEN_SHA256"] = LocalTokenDigest();
#else
        throw new InvalidOperationException("Customer provisioning unavailable");
#endif
        worker = new Process { StartInfo = info, EnableRaisingEvents = true };
        worker.Exited += delegate { if (!stopping) Environment.Exit(2); };
        worker.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) {
            if (e.Data == "SIGMA_LISTENING") started.Set();
        };
        worker.ErrorDataReceived += delegate { };
        RequestAdditionalTime(60000);
        worker.Start();
        worker.BeginOutputReadLine();
        worker.BeginErrorReadLine();
        if (!started.WaitOne(50000)) { OnStop(); throw new System.TimeoutException(); }
    }
    protected override void OnShutdown() { OnStop(); }
    protected override void OnStop() {
        stopping = true;
        if (worker == null || worker.HasExited) return;
        worker.StandardInput.Close();
        if (!worker.WaitForExit(15000)) worker.Kill();
        worker.Dispose();
        worker = null;
    }
}
