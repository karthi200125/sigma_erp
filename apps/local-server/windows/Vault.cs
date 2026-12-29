using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;

// Isolated qualification build only. No caller-specified identities or paths.
static class Vault {
    // Services have no console. Use only the inherited binary pipe handles.
    [DllImport("kernel32.dll")]
    static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32.dll")]
    static extern uint GetFileType(SafeFileHandle handle);
    static FileStream Pipe(int id, FileAccess access) {
        var handle = new SafeFileHandle(GetStdHandle(id), false);
        if (handle.IsInvalid || GetFileType(handle) != 3) throw new IOException();
        return new FileStream(handle, access, 1, false);
    }
    static int Main(string[] args) {
        try {
            var sid = WindowsIdentity.GetCurrent().User;
            var service = new NTAccount("NT SERVICE", "SigmaERPIsolatedCI").Translate(typeof(SecurityIdentifier));
            if (!sid.Equals(service)) return 5;
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "SigmaERPIsolatedCI-Encrypted");
            if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) return 5;
            var acl = Directory.GetAccessControl(dir);
            if (!acl.AreAccessRulesProtected) return 6;
            foreach (FileSystemAccessRule rule in acl.GetAccessRules(true, true, typeof(SecurityIdentifier))) {
                if (rule.AccessControlType == AccessControlType.Allow &&
                    !sid.Equals(rule.IdentityReference) && rule.IdentityReference.Value != "S-1-5-18") return 6;
            }
            if (args.Length != 1 || (args[0] != "seal" && args[0] != "open")) return 2;
            // Windows child-process pipes can remain open until the child exits.
            // Read one bounded frame without waiting for EOF.
            using (var stream = Pipe(-10, FileAccess.Read)) {
                var header = new byte[4];
                ReadFully(stream, header);
                int size = BitConverter.ToInt32(header, 0);
                if (size < 64 || size > 4096) return 2;
                var data = new byte[size];
                try {
                    ReadFully(stream, data);
                    var entropy = sid.GetBinaryFormBytes();
                    byte[] output = args[0] == "seal"
                        ? ProtectedData.Protect(data, entropy, DataProtectionScope.LocalMachine)
                        : ProtectedData.Unprotect(data, entropy, DataProtectionScope.LocalMachine);
                    try { using (var pipe = Pipe(-11, FileAccess.Write)) pipe.Write(output, 0, output.Length); }
                    finally { Array.Clear(output, 0, output.Length); }
                } finally { Array.Clear(data, 0, data.Length); }
            }
            return 0;
        } catch (CryptographicException) { return 7; }
          catch (EndOfStreamException) { return 9; }
          catch (IOException) { return 8; }
          catch { return 1; }
    }
    static void ReadFully(Stream stream, byte[] data) {
        int pos = 0;
        while (pos < data.Length) {
            int n = stream.Read(data, pos, data.Length - pos);
            if (n == 0) throw new EndOfStreamException();
            pos += n;
        }
    }
    static byte[] GetBinaryFormBytes(this SecurityIdentifier sid) {
        byte[] value = new byte[sid.BinaryLength];
        sid.GetBinaryForm(value, 0);
        return value;
    }
}
