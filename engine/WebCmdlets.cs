#nullable enable
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Management.Automation;
using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Text.Json;

namespace ExtraCmdlets
{
    // The SDK web cmdlets configure HttpClient options unavailable in
    // browser-wasm. Replace them with commands that use the JS bridge.
    internal static class WebCmdlets
    {
        internal static readonly CmdletFeature Feature = new("Web", commands =>
        {
            const string module = "Microsoft.PowerShell.Utility";
            commands.Replace("Invoke-RestMethod", typeof(Microsoft.PowerShell.Commands.InvokeRestMethodCommand),
                typeof(InvokeRestMethodCommand), module);
            commands.Replace("Invoke-WebRequest", typeof(Microsoft.PowerShell.Commands.InvokeWebRequestCommand),
                typeof(InvokeWebRequestCommand), module);
        });
    }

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
        internal bool TextOnly;
        internal string? DecodedText;
        internal string Content => DecodedText ?? Encoding.UTF8.GetString(Body);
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
                DecodedText = root.TryGetProperty("decodedText", out var text) &&
                              text.ValueKind == JsonValueKind.String ? text.GetString() : null,
                TextOnly = root.TryGetProperty("textOnly", out var textOnly) &&
                           textOnly.ValueKind == JsonValueKind.True,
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
            var text = result.Content;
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
            if (result.TextOnly)
            {
                throw new InvalidOperationException(
                    "Synchronous XHR on the main thread cannot preserve response bytes. Use a Worker for -OutFile.");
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
            var content = result.Content;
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
}
