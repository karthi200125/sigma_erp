using System;
using System.IO;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;

// Isolated qualification build only. No caller-specified identities or paths.
static class Vault {
    static int Main(string[] args) {
        try {
            var sid = WindowsIdentity.GetCurrent().User;
            var service = new NTAccount("NT SERVICE", "SigmaERPIsolatedCI").Translate(typeof(SecurityIdentifier));
            if (!sid.Equals(service)) return 5;
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "SigmaERPIsolatedCI", "encrypted");
            if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) return 5;
            var acl = Directory.GetAccessControl(dir);
            if (!acl.AreAccessRulesProtected) return 5;
            foreach (FileSystemAccessRule rule in acl.GetAccessRules(true, true, typeof(SecurityIdentifier))) {
                if (rule.AccessControlType == AccessControlType.Allow &&
                    !sid.Equals(rule.IdentityReference) && rule.IdentityReference.Value != "S-1-5-18") return 5;
            }
            if (args.Length != 1 || (args[0] != "seal" && args[0] != "open")) return 2;
            using (var stream = new MemoryStream()) {
                Console.OpenStandardInput().CopyTo(stream);
                var data = stream.ToArray();
                Array.Clear(stream.GetBuffer(), 0, (int)stream.Length);
                try {
                    if (data.Length < 64 || data.Length > 4096) return 2;
                    var entropy = sid.GetBinaryFormBytes();
                    byte[] output = args[0] == "seal"
                        ? ProtectedData.Protect(data, entropy, DataProtectionScope.LocalMachine)
                        : ProtectedData.Unprotect(data, entropy, DataProtectionScope.LocalMachine);
                    try { Console.OpenStandardOutput().Write(output, 0, output.Length); }
                    finally { Array.Clear(output, 0, output.Length); }
                } finally { Array.Clear(data, 0, data.Length); }
            }
            return 0;
        } catch { return 1; }
    }
    static byte[] GetBinaryFormBytes(this SecurityIdentifier sid) {
        byte[] value = new byte[sid.BinaryLength];
        sid.GetBinaryForm(value, 0);
        return value;
    }
}
