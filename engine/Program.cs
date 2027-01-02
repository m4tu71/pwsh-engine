using System;
using System.Linq;
using System.Text.Json;
using System.Runtime.InteropServices.JavaScript;
using System.Threading.Tasks;

Console.WriteLine("PwshEngine starting");
WasmBootstrap.Configure();
PwshEngine.MarkStarted();

// Keep the runtime alive so JSExport calls can be served.
while (true)
{
    await Task.Delay(1000);
}

public partial class PwshEngine
{
    // Only startup knows which cmdlets ship and which JS services they need.
    private static readonly (CmdletFeature Feature, string? Service)[] Bundled =
    [
#if INCLUDE_ARCHIVE
        (ExtraCmdlets.ArchiveCmdlets.Feature, null),
#endif
#if INCLUDE_WEB
        (ExtraCmdlets.WebCmdlets.Feature, "httpSync"),
#endif
    ];

    [JSExport]
    internal static string GetFeatures() =>
        JsonSerializer.Serialize(Bundled.ToDictionary(item => item.Feature.Id, item => item.Service));

    private static RunspaceSession? _session;
    private static RunspaceSession Session =>
        _session ?? throw new InvalidOperationException("Engine is not initialized.");
    private static bool _started;

    internal static void MarkStarted() => _started = true;

    [JSExport]
    internal static bool IsStarted() => _started;

    [JSExport]
    internal static string Execute(string code) => ScriptExecutor.Execute(Session, code);

    [JSExport]
    internal static string Analyze(string code) => ScriptAnalyzer.Analyze(code);

    [JSExport]
    internal static string ExecuteWithParameters(string code, string parameters) =>
        ScriptExecutor.Execute(Session, code, parameters);

    [JSExport]
    internal static string Initialize(string[] enabled)
    {
        var features = enabled.Select(id =>
            Bundled.FirstOrDefault(item => item.Feature.Id == id).Feature
                ?? throw new InvalidOperationException($"{id}: feature is not bundled.")).ToArray();
        _session = new RunspaceSession(features);
        // NOTE: warming up the runspace here (executing a pipeline during
        // startup) freezes the page in real browsers. The first user
        // execution pays the initialization cost instead.
        return EngineVersion;
    }

    internal const string EngineVersion = "0.1.4";

    [JSExport]
    internal static void Reset() => Session.Reset();

    [JSExport]
    internal static void WriteFile(string path, byte[] data) => VirtualFileSystem.WriteFile(path, data);

    [JSExport]
    internal static byte[] ReadFile(string path) => VirtualFileSystem.ReadFile(path);

    [JSExport]
    internal static string FileMetadata(string operation, string path) =>
        VirtualFileSystem.Metadata(operation, path);
}
