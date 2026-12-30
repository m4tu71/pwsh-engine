using System.Management.Automation.Runspaces;

internal sealed class RunspaceSession(params CmdletFeature[] features)
{
    private Runspace? _runspace;

    internal Runspace GetRunspace()
    {
        if (_runspace == null)
        {
            var iss = PowerShellBootstrap.CreateSessionState(features);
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

    internal void Reset()
    {
        _runspace?.Dispose();
        _runspace = null;
    }
}
