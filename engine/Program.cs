using System;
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
    private static readonly RunspaceSession Session = new(
        ExtraCmdlets.ArchiveCmdlets.Feature, ExtraCmdlets.WebCmdlets.Feature);
    private static bool _started;

    internal static void MarkStarted() => _started = true;

    [JSExport]
    internal static bool IsStarted() => _started;

    [JSExport]
    internal static string Execute(string code) => ScriptExecutor.Execute(Session, code);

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
    internal static void Reset() => Session.Reset();
}
