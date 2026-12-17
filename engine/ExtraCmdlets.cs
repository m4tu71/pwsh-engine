#nullable enable
// Cmdlets that are not part of the PowerShell SDK assemblies but are
// expected in a usable PowerShell environment:
//
// - Compress-Archive / Expand-Archive (Microsoft.PowerShell.Archive
//   is a script module in the pwsh distribution, not in the SDK).
//   Implemented here on System.IO.Compression with the same basic
//   parameter surface.
// - Invoke-RestMethod / Invoke-WebRequest replacements. The SDK
//   versions build an HttpClient with options that throw
//   PlatformNotSupportedException in browser-wasm. These versions go
//   through a synchronous XMLHttpRequest provided by the JS layer
//   (globalThis.__pwshHttpSync), which works in a Web Worker and is
//   subject to CORS like any browser request.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Management.Automation;
using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Text.Json;

namespace ExtraCmdlets
{
    internal static partial class HttpBridge
    {
        [JSImport("globalThis.__pwshHttpSync")]
        internal static partial string HttpSync(string requestJson);
    }

    public sealed class HttpResult
    {
        public int Status;
        public string StatusText = "";
        public Dictionary<string, string> Headers = new();
        public byte[] Body = Array.Empty<byte>();
    }

    internal static class HttpHelper
    {
        public static HttpResult Send(
            string method, string uri, IDictionary? headers,
            byte[]? body, string? contentType, int timeoutSec)
        {
            var headerMap = new Dictionary<string, string>();
            if (headers != null)
            {
                foreach (DictionaryEntry entry in headers)
                {
                    headerMap[entry.Key?.ToString() ?? ""] =
                        entry.Value?.ToString() ?? "";
                }
            }
            if (!string.IsNullOrEmpty(contentType))
            {
                headerMap["Content-Type"] = contentType;
            }

            var request = JsonSerializer.Serialize(new
            {
                method,
                uri,
                headers = headerMap,
                bodyBase64 = body == null ? null : Convert.ToBase64String(body),
                timeoutMs = timeoutSec > 0 ? timeoutSec * 1000 : 0,
            });

            string responseJson;
            try
            {
                responseJson = HttpBridge.HttpSync(request);
            }
            catch (Exception ex)
            {
                throw new InvalidOperationException(
                    "Network request failed: " + ex.Message, ex);
            }

            using var doc = JsonDocument.Parse(responseJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("error", out var error))
            {
                throw new InvalidOperationException(
                    "Network request failed: " + error.GetString());
            }

            var result = new HttpResult
            {
                Status = root.GetProperty("status").GetInt32(),
                StatusText = root.TryGetProperty("statusText", out var st)
                    ? st.GetString() ?? "" : "",
                Body = root.TryGetProperty("bodyBase64", out var bb) &&
                       bb.ValueKind == JsonValueKind.String
                    ? Convert.FromBase64String(bb.GetString() ?? "")
                    : Array.Empty<byte>(),
            };
            if (root.TryGetProperty("headers", out var hs) &&
                hs.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in hs.EnumerateObject())
                {
                    result.Headers[prop.Name] = prop.Value.GetString() ?? "";
                }
            }
            return result;
        }

        public static byte[]? BodyBytes(object? body, string? contentType)
        {
            switch (body)
            {
                case null:
                    return null;
                case byte[] bytes:
                    return bytes;
                case string text:
                    return Encoding.UTF8.GetBytes(text);
                case IDictionary dict:
                {
                    var pairs = new List<string>();
                    foreach (DictionaryEntry entry in dict)
                    {
                        pairs.Add(Uri.EscapeDataString(entry.Key?.ToString() ?? "") +
                                  "=" + Uri.EscapeDataString(entry.Value?.ToString() ?? ""));
                    }
                    return Encoding.UTF8.GetBytes(string.Join("&", pairs));
                }
                case PSObject ps:
                    return BodyBytes(ps.BaseObject, contentType);
                default:
                    return Encoding.UTF8.GetBytes(body.ToString() ?? "");
            }
        }

        public static object? ParseContent(HttpResult result)
        {
            var text = Encoding.UTF8.GetString(result.Body);
            var contentType = "";
            foreach (var kv in result.Headers)
            {
                if (kv.Key.Equals("content-type", StringComparison.OrdinalIgnoreCase))
                {
                    contentType = kv.Value;
                }
            }

            var trimmed = text.TrimStart();
            if (contentType.Contains("json") ||
                trimmed.StartsWith("{") || trimmed.StartsWith("["))
            {
                try
                {
                    using var doc = JsonDocument.Parse(text);
                    return ConvertJson(doc.RootElement);
                }
                catch (JsonException)
                {
                    // Fall through to plain text.
                }
            }
            if (contentType.Contains("xml") || trimmed.StartsWith("<"))
            {
                try
                {
                    var xml = new System.Xml.XmlDocument();
                    xml.LoadXml(text);
                    return xml;
                }
                catch (System.Xml.XmlException)
                {
                    // Fall through to plain text.
                }
            }
            return text;
        }

        private static object? ConvertJson(JsonElement element)
        {
            switch (element.ValueKind)
            {
                case JsonValueKind.Object:
                {
                    var obj = new PSObject();
                    foreach (var prop in element.EnumerateObject())
                    {
                        obj.Properties.Add(
                            new PSNoteProperty(prop.Name, ConvertJson(prop.Value)));
                    }
                    return obj;
                }
                case JsonValueKind.Array:
                {
                    var list = new List<object?>();
                    foreach (var item in element.EnumerateArray())
                    {
                        list.Add(ConvertJson(item));
                    }
                    return list.ToArray();
                }
                case JsonValueKind.String:
                    return element.GetString();
                case JsonValueKind.Number:
                    if (element.TryGetInt64(out var l)) return l;
                    return element.GetDouble();
                case JsonValueKind.True:
                    return true;
                case JsonValueKind.False:
                    return false;
                default:
                    return null;
            }
        }
    }

    public abstract class WebCmdletBase : PSCmdlet
    {
        [Parameter(Mandatory = true, Position = 0)]
        public string Uri { get; set; } = "";

        [Parameter]
        public string Method { get; set; } = "Get";

        [Parameter]
        public IDictionary? Headers { get; set; }

        [Parameter]
        public object? Body { get; set; }

        [Parameter]
        public string? ContentType { get; set; }

        [Parameter]
        public string? UserAgent { get; set; }

        [Parameter]
        public string? OutFile { get; set; }

        [Parameter]
        public SwitchParameter PassThru { get; set; }

        [Parameter]
        public SwitchParameter SkipHttpErrorCheck { get; set; }

        [Parameter]
        public int TimeoutSec { get; set; }

        protected HttpResult SendRequest()
        {
            var headers = Headers == null
                ? new Hashtable()
                : new Hashtable(Headers);
            if (!string.IsNullOrEmpty(UserAgent))
            {
                headers["User-Agent"] = UserAgent;
            }
            var contentType = ContentType;
            if (contentType == null && Body is IDictionary)
            {
                contentType = "application/x-www-form-urlencoded";
            }
            var result = HttpHelper.Send(
                Method.ToUpperInvariant(), Uri, headers,
                HttpHelper.BodyBytes(Body, contentType),
                contentType, TimeoutSec);

            if (result.Status >= 400 && !SkipHttpErrorCheck)
            {
                var message = $"Response status code does not indicate success: {result.Status} ({result.StatusText}).";
                ThrowTerminatingError(new ErrorRecord(
                    new InvalidOperationException(message),
                    "WebCmdletWebResponseException",
                    ErrorCategory.InvalidOperation, Uri));
            }
            return result;
        }

        protected bool WriteOutFile(HttpResult result)
        {
            if (string.IsNullOrEmpty(OutFile))
            {
                return false;
            }
            var path = SessionState.Path.GetUnresolvedProviderPathFromPSPath(OutFile);
            File.WriteAllBytes(path, result.Body);
            return !PassThru;
        }
    }

    [Cmdlet(VerbsLifecycle.Invoke, "RestMethod")]
    [OutputType(typeof(object))]
    public sealed class InvokeRestMethodCommand : WebCmdletBase
    {
        protected override void ProcessRecord()
        {
            var result = SendRequest();
            if (WriteOutFile(result))
            {
                return;
            }
            WriteObject(HttpHelper.ParseContent(result));
        }
    }

    [Cmdlet(VerbsLifecycle.Invoke, "WebRequest")]
    [OutputType(typeof(PSObject))]
    public sealed class InvokeWebRequestCommand : WebCmdletBase
    {
        protected override void ProcessRecord()
        {
            var result = SendRequest();
            if (WriteOutFile(result))
            {
                return;
            }
            var content = Encoding.UTF8.GetString(result.Body);
            var headers = new Hashtable();
            foreach (var kv in result.Headers)
            {
                headers[kv.Key] = kv.Value;
            }
            var obj = new PSObject();
            obj.Properties.Add(new PSNoteProperty("StatusCode", result.Status));
            obj.Properties.Add(new PSNoteProperty("StatusDescription", result.StatusText));
            obj.Properties.Add(new PSNoteProperty("Content", content));
            obj.Properties.Add(new PSNoteProperty("RawContent", content));
            obj.Properties.Add(new PSNoteProperty("RawContentLength", result.Body.Length));
            obj.Properties.Add(new PSNoteProperty("Headers", headers));
            WriteObject(obj);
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
