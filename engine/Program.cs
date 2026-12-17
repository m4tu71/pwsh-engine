using System;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Threading.Tasks;

Console.WriteLine("PwshEngine starting");

// PowerShell's own unmanaged-dll handler throws when Assembly.Location is
// empty (browser-wasm). Register ours first so native loads (syslog etc.)
// simply report "not found" instead.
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
try
{
    System.IO.File.WriteAllText("/powershell.config.json",
        "{\"LogLevel\":\"None\",\"LogChannels\":\"None\"}");
}
catch { }
Environment.SetEnvironmentVariable("HOME", "/");
Environment.SetEnvironmentVariable("PSHOME", "/");
Environment.SetEnvironmentVariable("POWERSHELL_TELEMETRY_OPTOUT", "1");
Environment.SetEnvironmentVariable("POWERSHELL_UPDATECHECK", "Off");

PwshEngine.MarkStarted();

// Keep the runtime alive so JSExport calls can be served.
while (true)
{
    await Task.Delay(1000);
}

public partial class PwshEngine
{
    private static Runspace? _runspace;
    private static bool _started;

    internal static void MarkStarted() => _started = true;

    [JSExport]
    internal static bool IsStarted() => _started;

    private static Runspace GetRunspace()
    {
        if (_runspace == null)
        {
            // In browser-wasm, Assembly.Location is empty and the default
            // InitialSessionState fails with applicationBase == null.
            // Build an empty session state and register cmdlets by scanning
            // the command assemblies for [Cmdlet] attributes instead.
            Environment.SetEnvironmentVariable("PSHOME", "/");
            var iss = InitialSessionState.Create();
            iss.LanguageMode = PSLanguageMode.FullLanguage;
            DisableMshLog();
            iss.Providers.Add(new SessionStateProviderEntry(
                "FileSystem",
                typeof(Microsoft.PowerShell.Commands.FileSystemProvider),
                null));
            RegisterCmdlets(iss);
            _runspace = RunspaceFactory.CreateRunspace(iss);
            // Browser-wasm is single-threaded; pipelines must run on the
            // current thread instead of spawning a worker thread.
            _runspace.ThreadOptions = PSThreadOptions.UseCurrentThread;
            _runspace.Open();
            try
            {
                System.IO.Directory.CreateDirectory("/work");
                _runspace.SessionStateProxy.Path.SetLocation("/work");
            }
            catch { }
        }
        return _runspace;
    }

    [JSExport]
    internal static string Execute(string code)
    {
        var output = new StringBuilder();
        var errors = new StringBuilder();
        var warnings = new StringBuilder();
        bool hadErrors = false;

        try
        {
            using var ps = PowerShell.Create();
            ps.Runspace = GetRunspace();
            ps.AddScript(code);
            ps.AddCommand("Out-String").AddParameter("Width", 120);

            var results = ps.Invoke();
            foreach (var result in results)
            {
                output.Append(result?.ToString());
            }

            hadErrors = ps.HadErrors;
            foreach (var error in ps.Streams.Error)
            {
                errors.AppendLine(error.ToString());
            }
            foreach (var warning in ps.Streams.Warning)
            {
                warnings.AppendLine(warning.ToString());
            }
            foreach (var info in ps.Streams.Information)
            {
                output.AppendLine(info.ToString());
            }
            foreach (var verbose in ps.Streams.Verbose)
            {
                output.AppendLine(verbose.ToString());
            }
            foreach (var debug in ps.Streams.Debug)
            {
                output.AppendLine(debug.ToString());
            }
        }
        catch (Exception ex)
        {
            hadErrors = true;
            errors.AppendLine(ex.ToString());
        }

        // JsonSerializer reflection is disabled in the wasm publish
        // profile, so build the JSON by hand.
        return "{\"output\":" + JsonString(output.ToString())
            + ",\"errors\":" + JsonString(errors.ToString())
            + ",\"warnings\":" + JsonString(warnings.ToString())
            + ",\"hadErrors\":" + (hadErrors ? "true" : "false") + "}";
    }

    private static string JsonString(string value)
    {
        var sb = new StringBuilder(value.Length + 2);
        sb.Append('"');
        foreach (var c in value)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append($"\\u{(int)c:x4}");
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    private static void DisableMshLog()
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

    private static void RegisterCmdlets(InitialSessionState iss)
    {
        // Assembly.GetTypes() and ReflectionTypeLoadException.Types are not
        // usable in the browser runtime profile, so register a curated list
        // of core cmdlets explicitly.
        var cmdlets = new (string Name, Type Type)[]
        {
            ("ForEach-Object", typeof(Microsoft.PowerShell.Commands.ForEachObjectCommand)),
            ("Where-Object", typeof(Microsoft.PowerShell.Commands.WhereObjectCommand)),
            ("Select-Object", typeof(Microsoft.PowerShell.Commands.SelectObjectCommand)),
            ("Sort-Object", typeof(Microsoft.PowerShell.Commands.SortObjectCommand)),
            ("Measure-Object", typeof(Microsoft.PowerShell.Commands.MeasureObjectCommand)),
            ("Group-Object", typeof(Microsoft.PowerShell.Commands.GroupObjectCommand)),
            ("Tee-Object", typeof(Microsoft.PowerShell.Commands.TeeObjectCommand)),
            ("Compare-Object", typeof(Microsoft.PowerShell.Commands.CompareObjectCommand)),
            ("Add-Member", typeof(Microsoft.PowerShell.Commands.AddMemberCommand)),
            ("Get-Member", typeof(Microsoft.PowerShell.Commands.GetMemberCommand)),
            ("Get-Command", typeof(Microsoft.PowerShell.Commands.GetCommandCommand)),
            ("Get-Unique", typeof(Microsoft.PowerShell.Commands.GetUniqueCommand)),
            ("Out-String", typeof(Microsoft.PowerShell.Commands.OutStringCommand)),
            ("Format-Table", typeof(Microsoft.PowerShell.Commands.FormatTableCommand)),
            ("Format-List", typeof(Microsoft.PowerShell.Commands.FormatListCommand)),
            ("Write-Host", typeof(Microsoft.PowerShell.Commands.WriteHostCommand)),
            ("Write-Output", typeof(Microsoft.PowerShell.Commands.WriteOutputCommand)),
            ("Read-Host", typeof(Microsoft.PowerShell.Commands.ReadHostCommand)),
            ("ConvertTo-Json", typeof(Microsoft.PowerShell.Commands.ConvertToJsonCommand)),
            ("ConvertFrom-Json", typeof(Microsoft.PowerShell.Commands.ConvertFromJsonCommand)),
            ("ConvertTo-Csv", typeof(Microsoft.PowerShell.Commands.ConvertToCsvCommand)),
            ("ConvertFrom-Csv", typeof(Microsoft.PowerShell.Commands.ConvertFromCsvCommand)),
            ("Get-Date", typeof(Microsoft.PowerShell.Commands.GetDateCommand)),
            ("Get-Random", typeof(Microsoft.PowerShell.Commands.GetRandomCommand)),
            ("New-Object", typeof(Microsoft.PowerShell.Commands.NewObjectCommand)),
            ("Invoke-Expression", typeof(Microsoft.PowerShell.Commands.InvokeExpressionCommand)),
            ("Get-Variable", typeof(Microsoft.PowerShell.Commands.GetVariableCommand)),
            ("Set-Variable", typeof(Microsoft.PowerShell.Commands.SetVariableCommand)),
            ("Get-Alias", typeof(Microsoft.PowerShell.Commands.GetAliasCommand)),
            ("Set-Alias", typeof(Microsoft.PowerShell.Commands.SetAliasCommand)),
            ("Get-Host", typeof(Microsoft.PowerShell.Commands.GetHostCommand)),
            ("Get-ChildItem", typeof(Microsoft.PowerShell.Commands.GetChildItemCommand)),
            ("Get-Item", typeof(Microsoft.PowerShell.Commands.GetItemCommand)),
            ("New-Item", typeof(Microsoft.PowerShell.Commands.NewItemCommand)),
            ("Remove-Item", typeof(Microsoft.PowerShell.Commands.RemoveItemCommand)),
            ("Get-Content", typeof(Microsoft.PowerShell.Commands.GetContentCommand)),
            ("Set-Content", typeof(Microsoft.PowerShell.Commands.SetContentCommand)),
            ("Test-Path", typeof(Microsoft.PowerShell.Commands.TestPathCommand)),
            ("Get-Location", typeof(Microsoft.PowerShell.Commands.GetLocationCommand)),
            ("Set-Location", typeof(Microsoft.PowerShell.Commands.SetLocationCommand)),
            ("Join-Path", typeof(Microsoft.PowerShell.Commands.JoinPathCommand)),
            ("Split-Path", typeof(Microsoft.PowerShell.Commands.SplitPathCommand)),
            ("Resolve-Path", typeof(Microsoft.PowerShell.Commands.ResolvePathCommand)),
            ("Out-Null", typeof(Microsoft.PowerShell.Commands.OutNullCommand)),
            ("Move-Item", typeof(Microsoft.PowerShell.Commands.MoveItemCommand)),
            ("Rename-Item", typeof(Microsoft.PowerShell.Commands.RenameItemCommand)),
            ("Add-Content", typeof(Microsoft.PowerShell.Commands.AddContentCommand)),
            ("Clear-Content", typeof(Microsoft.PowerShell.Commands.ClearContentCommand)),
            ("Select-String", typeof(Microsoft.PowerShell.Commands.SelectStringCommand)),
            ("Write-Warning", typeof(Microsoft.PowerShell.Commands.WriteWarningCommand)),
            ("Write-Verbose", typeof(Microsoft.PowerShell.Commands.WriteVerboseCommand)),
            ("Write-Debug", typeof(Microsoft.PowerShell.Commands.WriteDebugCommand)),
            ("Write-Error", typeof(Microsoft.PowerShell.Commands.WriteErrorCommand)),
            ("Start-Sleep", typeof(Microsoft.PowerShell.Commands.StartSleepCommand)),
            ("Get-FileHash", typeof(Microsoft.PowerShell.Commands.GetFileHashCommand)),
            ("Measure-Command", typeof(Microsoft.PowerShell.Commands.MeasureCommandCommand)),
            ("Push-Location", typeof(Microsoft.PowerShell.Commands.PushLocationCommand)),
            ("Pop-Location", typeof(Microsoft.PowerShell.Commands.PopLocationCommand)),
            ("Get-PSDrive", typeof(Microsoft.PowerShell.Commands.GetPSDriveCommand)),
            ("Get-Culture", typeof(Microsoft.PowerShell.Commands.GetCultureCommand)),
            ("ConvertTo-Html", typeof(Microsoft.PowerShell.Commands.ConvertToHtmlCommand)),
            ("ConvertFrom-StringData", typeof(Microsoft.PowerShell.Commands.ConvertFromStringDataCommand)),
            ("Set-StrictMode", typeof(Microsoft.PowerShell.Commands.SetStrictModeCommand)),
            ("Get-Verb", typeof(Microsoft.PowerShell.Commands.GetVerbCommand)),
            ("Get-TimeZone", typeof(Microsoft.PowerShell.Commands.GetTimeZoneCommand)),
            ("Get-ItemProperty", typeof(Microsoft.PowerShell.Commands.GetItemPropertyCommand)),
            ("Set-ItemProperty", typeof(Microsoft.PowerShell.Commands.SetItemPropertyCommand)),
        };
        foreach (var (name, type) in cmdlets)
        {
            try
            {
                iss.Commands.Add(new SessionStateCmdletEntry(name, type, null));
            }
            catch
            {
                // Unsupported cmdlet; skip it.
            }
        }
    }

    /// <summary>
    /// Creates the runspace and runs a first pipeline so the first user
    /// execution is fast. Returns the engine version.
    /// </summary>
    [JSExport]
    internal static string Initialize()
    {
        // NOTE: warming up the runspace here (executing a pipeline during
        // startup) freezes the page in real browsers. The first user
        // execution pays the initialization cost instead.
        return EngineVersion;
    }

    internal const string EngineVersion = "0.1.2";

    [JSExport]
    internal static void Reset()
    {
        _runspace?.Dispose();
        _runspace = null;
    }
}
