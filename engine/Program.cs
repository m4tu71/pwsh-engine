using System;
using System.Collections.Generic;
using System.Linq;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Threading.Tasks;

Console.WriteLine("PwshEngine starting");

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
            ImportSnapIns(iss);
            RegisterExtraCmdlets(iss);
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

    // Cmdlets implemented in ExtraCmdlets.cs: Compress/Expand-Archive
    // (not in the SDK) and Invoke-RestMethod/Invoke-WebRequest
    // replacements (the SDK versions throw PlatformNotSupported in
    // browser-wasm). Registered after the snap-ins so they take
    // precedence over the SDK web cmdlets.
    private static void RegisterExtraCmdlets(InitialSessionState iss)
    {
        // Remove the SDK web cmdlets so the replacements below are
        // the ones command discovery finds.
        foreach (var name in new[] { "Invoke-RestMethod", "Invoke-WebRequest" })
        {
            foreach (var entry in iss.Commands[name].ToArray())
            {
                if (entry is SessionStateCmdletEntry)
                {
                    iss.Commands.Remove(name, entry);
                }
            }
        }

        foreach (var (name, type, module) in new[]
        {
            ("Compress-Archive", typeof(ExtraCmdlets.CompressArchiveCommand), "Microsoft.PowerShell.Archive"),
            ("Expand-Archive", typeof(ExtraCmdlets.ExpandArchiveCommand), "Microsoft.PowerShell.Archive"),
            ("Invoke-RestMethod", typeof(ExtraCmdlets.InvokeRestMethodCommand), "Microsoft.PowerShell.Utility"),
            ("Invoke-WebRequest", typeof(ExtraCmdlets.InvokeWebRequestCommand), "Microsoft.PowerShell.Utility"),
        })
        {
            var entry = new SessionStateCmdletEntry(name, type, null);
            try
            {
                var snapInType = typeof(PowerShell).Assembly.GetType(
                    "System.Management.Automation.PSSnapInInfo");
                var empty = new System.Collections.ObjectModel.Collection<string>();
                var snapIn = Activator.CreateInstance(
                    snapInType!,
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public,
                    null,
                    new object?[]
                    {
                        module, true, "/", "PwshEngine", module,
                        new Version(7, 6), new Version(7, 6), empty, empty, null, null,
                    },
                    null);
                entry.GetType().GetMethod(
                    "SetPSSnapIn",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)
                    ?.Invoke(entry, new[] { snapIn });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"extra cmdlet {name} snap-in failed: " + ex.Message);
            }
            iss.Commands.Add(entry);
        }

    }

    // Registers the full cmdlet/provider set from the PowerShell SDK
    // assemblies. InitialSessionState.CreateDefault2() cannot be used:
    // it builds PSSnapInInfo from Assembly.Location, which is empty in
    // browser-wasm, so applicationBase ends up null. Instead, construct
    // PSSnapInInfo with a synthetic application base and import each
    // snap-in the same way CreateDefault2 does. The snap-in identity
    // matters beyond cosmetics: cmdlets check module-qualified provider
    // names (PathUtils.ResolveFilePath requires
    // Microsoft.PowerShell.Core\FileSystem), so hand-registered entries
    // without a snap-in break Out-File, Export/Import-Csv, and friends.
    private static void ImportSnapIns(InitialSessionState iss)
    {
        var issType = typeof(InitialSessionState);
        var flags = System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic;
        foreach (var prop in new[] { "BuiltInVariables", "BuiltInFunctions", "BuiltInAliases" })
        {
            try
            {
                // BuiltInVariables/BuiltInFunctions are fields;
                // BuiltInAliases is a property.
                var entries = issType.GetField(prop, flags)?.GetValue(null)
                    ?? issType.GetProperty(prop, flags)?.GetValue(null);
                if (entries is System.Collections.IEnumerable enumerable)
                {
                    foreach (var entry in enumerable)
                    {
                        switch (entry)
                        {
                            case SessionStateVariableEntry v: iss.Variables.Add(v); break;
                            case SessionStateCommandEntry c: iss.Commands.Add(c); break;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"builtin {prop} failed: " + ex.Message);
            }
        }

        // Unix-style aliases are excluded from the Unix build of
        // PowerShell because they would shadow native commands. There
        // are no native commands in the browser, so add them back.
        foreach (var (alias, definition) in new[]
        {
            ("ls", "Get-ChildItem"), ("cat", "Get-Content"), ("cp", "Copy-Item"),
            ("mv", "Move-Item"), ("rm", "Remove-Item"), ("rmdir", "Remove-Item"),
            ("mount", "New-PSDrive"), ("ps", "Get-Process"), ("kill", "Stop-Process"),
            ("clear", "Clear-Host"), ("sleep", "Start-Sleep"), ("sort", "Sort-Object"),
            ("tee", "Tee-Object"), ("diff", "Compare-Object"), ("compare", "Compare-Object"),
            ("ac", "Add-Content"), ("cpp", "Copy-ItemProperty"), ("write", "Write-Output"),
        })
        {
            iss.Commands.Add(new SessionStateAliasEntry(alias, definition));
        }

        var import = issType.GetMethod(
            "ImportPSSnapIn",
            System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
        foreach (var (module, assembly) in new[]
        {
            ("Microsoft.PowerShell.Core", "System.Management.Automation"),
            ("Microsoft.PowerShell.Utility", "Microsoft.PowerShell.Commands.Utility"),
            ("Microsoft.PowerShell.Management", "Microsoft.PowerShell.Commands.Management"),
            ("Microsoft.PowerShell.Security", "Microsoft.PowerShell.Security"),
            ("Microsoft.PowerShell.Host", "Microsoft.PowerShell.ConsoleHost"),
        })
        {
            try
            {
                var snapInType = typeof(PowerShell).Assembly.GetType(
                    "System.Management.Automation.PSSnapInInfo");
                var empty = new System.Collections.ObjectModel.Collection<string>();
                var snapIn = Activator.CreateInstance(
                    snapInType!,
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public,
                    null,
                    new object?[]
                    {
                        module, true, "/", assembly, module,
                        new Version(7, 6), new Version(7, 6), empty, empty, null, null,
                    },
                    null);
                var args = new object?[] { snapIn, null };
                import?.Invoke(iss, args);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"import {module} failed: " + ex);
            }
        }
    }

    [JSExport]
    internal static string Execute(string code)
    {
        var output = new StringBuilder();
        var errors = new StringBuilder();
        var warnings = new StringBuilder();
        var errorDetails = new List<string>();
        bool hadErrors = false;

        void AddError(ErrorRecord record)
        {
            hadErrors = true;
            errors.AppendLine(FormatError(record));
            errorDetails.Add(ErrorDetailJson(record));
        }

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
                AddError(error);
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
        catch (ParseException ex)
        {
            foreach (var parseError in ex.Errors)
            {
                hadErrors = true;
                errors.AppendLine(parseError.Message);
                errorDetails.Add(
                    "{\"message\":" + JsonString(parseError.Message)
                    + ",\"category\":\"ParserError\""
                    + ",\"fullyQualifiedErrorId\":" + JsonString(parseError.ErrorId)
                    + ",\"exceptionType\":\"System.Management.Automation.ParseException\""
                    + ",\"line\":" + parseError.Extent.StartLineNumber
                    + ",\"column\":" + parseError.Extent.StartColumnNumber
                    + ",\"positionMessage\":" + JsonString(
                        $"At line:{parseError.Extent.StartLineNumber} char:{parseError.Extent.StartColumnNumber}\n"
                        + $"+ {parseError.Extent.Text}")
                    + "}");
            }
        }
        catch (RuntimeException ex) when (ex.ErrorRecord is not null)
        {
            AddError(ex.ErrorRecord);
        }
        catch (Exception ex)
        {
            hadErrors = true;
            errors.AppendLine(ex.Message);
            errorDetails.Add(
                "{\"message\":" + JsonString(ex.Message)
                + ",\"exceptionType\":" + JsonString(ex.GetType().FullName ?? ex.GetType().Name)
                + "}");
        }

        // JsonSerializer reflection is disabled in the wasm publish
        // profile, so build the JSON by hand.
        return "{\"output\":" + JsonString(output.ToString())
            + ",\"errors\":" + JsonString(errors.ToString())
            + ",\"warnings\":" + JsonString(warnings.ToString())
            + ",\"hadErrors\":" + (hadErrors ? "true" : "false")
            + ",\"errorDetails\":[" + string.Join(",", errorDetails) + "]}";
    }

    /// <summary>
    /// Console-style error text: message plus position, like pwsh shows.
    /// The full structured fields ride along in errorDetails.
    /// </summary>
    private static string FormatError(ErrorRecord record)
    {
        var sb = new StringBuilder();
        sb.Append(record.ErrorDetails?.Message ?? record.Exception.Message);
        var position = record.InvocationInfo?.PositionMessage;
        if (!string.IsNullOrEmpty(position))
        {
            sb.AppendLine();
            sb.Append(position);
        }
        if (!string.IsNullOrEmpty(record.ErrorDetails?.RecommendedAction))
        {
            sb.AppendLine();
            sb.Append(record.ErrorDetails.RecommendedAction);
        }
        return sb.ToString();
    }

    private static string ErrorDetailJson(ErrorRecord record)
    {
        var info = record.InvocationInfo;
        var fields = new List<string>
        {
            "\"message\":" + JsonString(
                record.ErrorDetails?.Message ?? record.Exception.Message),
            "\"category\":" + JsonString(record.CategoryInfo.Category.ToString()),
            "\"fullyQualifiedErrorId\":" + JsonString(record.FullyQualifiedErrorId),
            "\"exceptionType\":" + JsonString(
                record.Exception.GetType().FullName ?? record.Exception.GetType().Name),
        };
        void AddString(string name, string? value)
        {
            if (!string.IsNullOrEmpty(value))
            {
                fields.Add(JsonString(name) + ":" + JsonString(value));
            }
        }
        AddString("activity", record.CategoryInfo.Activity);
        AddString("reason", record.CategoryInfo.Reason);
        AddString("targetName", record.CategoryInfo.TargetName);
        AddString("targetType", record.CategoryInfo.TargetType);
        AddString("commandName", info?.MyCommand?.Name);
        AddString("positionMessage", info?.PositionMessage);
        AddString("scriptStackTrace", record.ScriptStackTrace);
        AddString("recommendedAction", record.ErrorDetails?.RecommendedAction);
        if (info is not null && info.ScriptLineNumber > 0)
        {
            fields.Add("\"line\":" + info.ScriptLineNumber);
            fields.Add("\"column\":" + info.OffsetInLine);
        }
        return "{" + string.Join(",", fields) + "}";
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

    internal const string EngineVersion = "0.1.4";

    [JSExport]
    internal static void Reset()
    {
        _runspace?.Dispose();
        _runspace = null;
    }
}
