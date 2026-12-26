using System;
using System.Collections.Generic;
using System.Management.Automation;
using System.Management.Automation.Language;
using System.Text;

internal static class ExecutionJson
{
    internal static string Serialize(StringBuilder output, StringBuilder errors,
        StringBuilder warnings, bool hadErrors, List<string> errorDetails)
    {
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
    internal static string FormatError(ErrorRecord record)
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

    internal static string ErrorDetailJson(ParseError parseError)
    {
        return "{\"message\":" + JsonString(parseError.Message)
            + ",\"category\":\"ParserError\""
            + ",\"fullyQualifiedErrorId\":" + JsonString(parseError.ErrorId)
            + ",\"exceptionType\":\"System.Management.Automation.ParseException\""
            + ",\"line\":" + parseError.Extent.StartLineNumber
            + ",\"column\":" + parseError.Extent.StartColumnNumber
            + ",\"positionMessage\":" + JsonString(
                $"At line:{parseError.Extent.StartLineNumber} char:{parseError.Extent.StartColumnNumber}\n"
                + $"+ {parseError.Extent.Text}")
            + "}";
    }

    internal static string ErrorDetailJson(Exception ex)
    {
        return "{\"message\":" + JsonString(ex.Message)
            + ",\"exceptionType\":" + JsonString(ex.GetType().FullName ?? ex.GetType().Name)
            + "}";
    }

    internal static string ErrorDetailJson(ErrorRecord record)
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
}
