#nullable enable
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Management.Automation;
using System.Management.Automation.Runspaces;

namespace ExtraCmdlets
{
    // Microsoft.PowerShell.Archive ships as a script module outside the SDK.
    internal static class ArchiveCmdlets
    {
        internal static void Add(InitialSessionState iss)
        {
            const string module = "Microsoft.PowerShell.Archive";
            CmdletRegistration.Add(iss, "Compress-Archive", typeof(CompressArchiveCommand), module);
            CmdletRegistration.Add(iss, "Expand-Archive", typeof(ExpandArchiveCommand), module);
        }
    }

    public enum ArchiveCompressionLevel
    {
        Optimal,
        Fastest,
        NoCompression,
    }

    [Cmdlet(VerbsData.Compress, "Archive", DefaultParameterSetName = "Path")]
    public sealed class CompressArchiveCommand : PSCmdlet
    {
        [Parameter(Mandatory = true, Position = 0, ParameterSetName = "Path",
            ValueFromPipeline = true, ValueFromPipelineByPropertyName = true)]
        public string[] Path { get; set; } = Array.Empty<string>();

        [Parameter(Mandatory = true, ParameterSetName = "LiteralPath",
            ValueFromPipelineByPropertyName = true)]
        [Alias("PSPath")]
        public string[] LiteralPath { get; set; } = Array.Empty<string>();

        [Parameter(Mandatory = true, Position = 1)]
        public string DestinationPath { get; set; } = "";

        [Parameter]
        public ArchiveCompressionLevel CompressionLevel { get; set; } =
            ArchiveCompressionLevel.Optimal;

        [Parameter]
        public SwitchParameter Update { get; set; }

        [Parameter]
        public SwitchParameter Force { get; set; }

        [Parameter]
        public SwitchParameter PassThru { get; set; }

        private readonly List<string> _sources = new();

        protected override void ProcessRecord()
        {
            var inputs = ParameterSetName == "LiteralPath" ? LiteralPath : Path;
            foreach (var input in inputs)
            {
                if (ParameterSetName == "LiteralPath")
                {
                    _sources.Add(SessionState.Path
                        .GetUnresolvedProviderPathFromPSPath(input));
                }
                else
                {
                    foreach (var resolved in SessionState.Path
                                 .GetResolvedPSPathFromPSPath(input))
                    {
                        _sources.Add(resolved.ProviderPath);
                    }
                }
            }
        }

        protected override void EndProcessing()
        {
            var destination = SessionState.Path
                .GetUnresolvedProviderPathFromPSPath(DestinationPath);
            if (!destination.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) &&
                string.IsNullOrEmpty(System.IO.Path.GetExtension(destination)))
            {
                destination += ".zip";
            }

            var exists = File.Exists(destination);
            if (exists && !Force && !Update)
            {
                ThrowTerminatingError(new ErrorRecord(
                    new IOException(
                        $"The archive file {destination} already exists. Use the -Update parameter to update the existing archive file or use the -Force parameter to overwrite the existing archive file."),
                    "ArchiveFileExists", ErrorCategory.ResourceExists, destination));
            }
            if (exists && Force && !Update)
            {
                File.Delete(destination);
                exists = false;
            }

            var level = CompressionLevel switch
            {
                ArchiveCompressionLevel.Fastest => System.IO.Compression.CompressionLevel.Fastest,
                ArchiveCompressionLevel.NoCompression => System.IO.Compression.CompressionLevel.NoCompression,
                _ => System.IO.Compression.CompressionLevel.Optimal,
            };

            using (var archive = ZipFile.Open(
                       destination,
                       exists ? ZipArchiveMode.Update : ZipArchiveMode.Create))
            {
                foreach (var source in _sources)
                {
                    if (Directory.Exists(source))
                    {
                        var root = System.IO.Path.GetDirectoryName(
                            source.TrimEnd('/', '\\')) ?? "/";
                        foreach (var file in Directory.EnumerateFiles(
                                     source, "*", SearchOption.AllDirectories))
                        {
                            var entryName = System.IO.Path
                                .GetRelativePath(root, file)
                                .Replace('\\', '/');
                            AddEntry(archive, file, entryName, level);
                        }
                    }
                    else if (File.Exists(source))
                    {
                        AddEntry(archive, source,
                            System.IO.Path.GetFileName(source), level);
                    }
                    else
                    {
                        WriteError(new ErrorRecord(
                            new FileNotFoundException(
                                $"The path '{source}' either does not exist or is not a valid file system path."),
                            "ArchivePathNotFound", ErrorCategory.ObjectNotFound, source));
                    }
                }
            }

            if (PassThru)
            {
                WriteObject(new FileInfo(destination));
            }
        }

        private void AddEntry(
            ZipArchive archive, string file, string entryName,
            System.IO.Compression.CompressionLevel level)
        {
            var existing = archive.Mode == ZipArchiveMode.Update
                ? archive.GetEntry(entryName)
                : null;
            if (existing != null)
            {
                if (Update)
                {
                    existing.Delete();
                }
                else
                {
                    WriteError(new ErrorRecord(
                        new IOException(
                            $"The archive file contains an entry named '{entryName}'."),
                        "ArchiveEntryExists", ErrorCategory.ResourceExists, entryName));
                    return;
                }
            }
            archive.CreateEntryFromFile(file, entryName, level);
        }
    }

    [Cmdlet(VerbsData.Expand, "Archive", DefaultParameterSetName = "Path")]
    public sealed class ExpandArchiveCommand : PSCmdlet
    {
        [Parameter(Mandatory = true, Position = 0, ParameterSetName = "Path",
            ValueFromPipeline = true, ValueFromPipelineByPropertyName = true)]
        public string[] Path { get; set; } = Array.Empty<string>();

        [Parameter(Mandatory = true, ParameterSetName = "LiteralPath",
            ValueFromPipelineByPropertyName = true)]
        [Alias("PSPath")]
        public string[] LiteralPath { get; set; } = Array.Empty<string>();

        [Parameter(Position = 1)]
        public string? DestinationPath { get; set; }

        [Parameter]
        public SwitchParameter Force { get; set; }

        [Parameter]
        public SwitchParameter PassThru { get; set; }

        protected override void ProcessRecord()
        {
            var inputs = ParameterSetName == "LiteralPath" ? LiteralPath : Path;
            foreach (var input in inputs)
            {
                var archivePath = ParameterSetName == "LiteralPath"
                    ? SessionState.Path.GetUnresolvedProviderPathFromPSPath(input)
                    : SessionState.Path.GetResolvedPSPathFromPSPath(input)[0].ProviderPath;
                if (!archivePath.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) &&
                    !File.Exists(archivePath) && File.Exists(archivePath + ".zip"))
                {
                    archivePath += ".zip";
                }

                var destination = string.IsNullOrEmpty(DestinationPath)
                    ? SessionState.Path.CurrentFileSystemLocation.ProviderPath
                    : SessionState.Path.GetUnresolvedProviderPathFromPSPath(DestinationPath);
                Directory.CreateDirectory(destination);
                ZipFile.ExtractToDirectory(archivePath, destination, Force);

                if (PassThru)
                {
                    WriteObject(new DirectoryInfo(destination));
                }
            }
        }
    }
}
