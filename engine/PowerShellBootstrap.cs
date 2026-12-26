using System;
using System.Linq;
using System.Management.Automation;
using System.Management.Automation.Runspaces;

internal static class PowerShellBootstrap
{
    internal static InitialSessionState CreateSessionState()
    {
        Environment.SetEnvironmentVariable("PSHOME", "/");
        var iss = InitialSessionState.Create();
        iss.LanguageMode = PSLanguageMode.FullLanguage;
        WasmBootstrap.DisableMshLog();
        RegisterBuiltIns(iss);
        ImportSnapIns(iss);
        RegisterExtraCmdlets(iss);
        return iss;
    }

    private static void RegisterBuiltIns(InitialSessionState iss)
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
}
