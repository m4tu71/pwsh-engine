using System;
using System.Management.Automation;

internal static class WasmBootstrap
{
    internal static void Configure()
    {
        RegisterNativeResolver();
        DisableLogChannels();
        Environment.SetEnvironmentVariable("HOME", "/");
        Environment.SetEnvironmentVariable("PSHOME", "/");
        Environment.SetEnvironmentVariable("POWERSHELL_TELEMETRY_OPTOUT", "1");
        Environment.SetEnvironmentVariable("POWERSHELL_UPDATECHECK", "Off");
    }

    private static void RegisterNativeResolver()
    {
        // PowerShell's own unmanaged-dll handler throws when Assembly.Location is
        // empty (browser-wasm). Register ours first so native loads (syslog etc.)
        // simply report "not found" instead.
        // libpsl-native entry points are linked into the wasm module itself
        // (engine/native/libpsl-native.c) and bound through the generated
        // P/Invoke table, so no library file is loaded for them.
        System.Runtime.Loader.AssemblyLoadContext.Default.ResolvingUnmanagedDll +=
            (context, name) =>
            {
                // Returning Zero would fall through to PowerShell's handler, which
                // throws. Return a handle to an already-loaded native library so
                // resolution stops here; the P/Invoke itself will fail later and
                // PowerShell treats syslog as unavailable.
                foreach (var candidate in new[] { "System.Native", "dotnet.native", "libSystem.Native" })
                {
                    if (System.Runtime.InteropServices.NativeLibrary.TryLoad(candidate, out var handle))
                        return handle;
                }
                return IntPtr.Zero;
            };
    }

    private static void DisableLogChannels()
    {
        try
        {
            System.IO.File.WriteAllText("/powershell.config.json",
                "{\"LogLevel\":\"None\",\"LogChannels\":\"None\"}");
        }
        catch { }
    }

    internal static void DisableMshLog()
    {
        // MshLog lazily creates a syslog provider on runspace open, which
        // P/Invokes into libpsl-native and fails in the browser.
        // Pre-populate its provider cache with empty collections so no
        // provider is ever created.
        try
        {
            var asm = typeof(PowerShell).Assembly;
            var mshLog = asm.GetType("System.Management.Automation.MshLog");
            var field = mshLog?.GetField("s_logProviders",
                System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic);
            if (field?.GetValue(null) is System.Collections.IDictionary providers)
            {
                var collectionType = typeof(System.Collections.ObjectModel.Collection<>)
                    .MakeGenericType(asm.GetType("System.Management.Automation.LogProvider")!);
                foreach (var shellId in new[] { "Microsoft.PowerShell", "", "DefaultHost", "ConsoleHost" })
                {
                    providers[shellId] = Activator.CreateInstance(collectionType);
                }
            }
        }
        catch
        {
            // Best effort; runspace open will surface the real error.
        }
    }
}
