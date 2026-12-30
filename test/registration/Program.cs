// Run with dotnet run --project test/registration. Inspect registration without opening
// a runspace or making any HTTP requests. The browser tests cover the default reset path.
using System;
using System.Collections.Generic;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using ExtraCmdlets;

const string utility = "Microsoft.PowerShell.Utility";
const string archive = "Microsoft.PowerShell.Archive";

static void Check(InitialSessionState state, string name, Type? expected, string module)
{
    var entries = state.Commands[name];
    if (expected == null && entries.Count == 0) return;
    if (entries.Count == 1 && entries[0] is SessionStateCmdletEntry entry &&
        entry.ImplementingType == expected && entry.PSSnapIn?.Name == module) return;
    throw new Exception($"Unexpected registration for {name}, expected {expected?.FullName ?? "no entry"}.");
}

foreach (var webEnabled in new[] { false, true })
foreach (var archiveEnabled in new[] { false, true })
{
    var features = new List<CmdletFeature>();
    if (archiveEnabled) features.Add(ArchiveCmdlets.Feature);
    if (webEnabled) features.Add(WebCmdlets.Feature);
    var state = PowerShellBootstrap.CreateSessionState(features.ToArray());
    Check(state, "Invoke-RestMethod", webEnabled ? typeof(InvokeRestMethodCommand)
        : typeof(Microsoft.PowerShell.Commands.InvokeRestMethodCommand), utility);
    Check(state, "Invoke-WebRequest", webEnabled ? typeof(InvokeWebRequestCommand)
        : typeof(Microsoft.PowerShell.Commands.InvokeWebRequestCommand), utility);
    Check(state, "Compress-Archive", archiveEnabled ? typeof(CompressArchiveCommand) : null, archive);
    Check(state, "Expand-Archive", archiveEnabled ? typeof(ExpandArchiveCommand) : null, archive);
}

var test = new CmdletFeature("Test", commands =>
    commands.Add("Get-Fixture", typeof(GetFixtureCommand), "Fixture"));
Check(PowerShellBootstrap.CreateSessionState(test), "Get-Fixture", typeof(GetFixtureCommand), "Fixture");

static void ExpectFailure(string detail, params CmdletFeature[] features)
{
    try { PowerShellBootstrap.CreateSessionState(features); }
    catch (InvalidOperationException ex) when (ex.Message.Contains(detail)) { return; }
    throw new Exception($"Expected registration failure containing '{detail}'.");
}

ExpectFailure("Duplicate feature", test, test with { Id = "test" });
ExpectFailure("Get-Fixture", test, test with { Id = "Other" });
ExpectFailure("Invoke-WebRequest", new CmdletFeature("Collision", commands =>
    commands.Add("Invoke-WebRequest", typeof(GetFixtureCommand), "Fixture")));
ExpectFailure("Get-Fixture", new CmdletFeature("Missing", commands =>
    commands.Replace("Get-Fixture", typeof(GetFixtureCommand), typeof(GetFixtureCommand), "Fixture")));
ExpectFailure("ExtraCmdlets.InvokeRestMethodCommand", WebCmdlets.Feature, WebCmdlets.Feature with { Id = "Other" });
ExpectFailure("Get-Fixture", test, new CmdletFeature("WrongModule", commands =>
    commands.Replace("Get-Fixture", typeof(GetFixtureCommand), typeof(GetFixtureCommand), "Other")));

Console.WriteLine("Cmdlet registration checks passed");

[Cmdlet("Get", "Fixture")]
public sealed class GetFixtureCommand : Cmdlet { }
