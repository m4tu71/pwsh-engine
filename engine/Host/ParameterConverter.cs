using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

internal static class ParameterConverter
{
    internal static Dictionary<string, object?> Read(string json)
    {
        using var document = JsonDocument.Parse(json);
        var parameters = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);
        foreach (var property in document.RootElement.EnumerateObject())
        {
            var value = property.Value;
            parameters.Add(property.Name, value.ValueKind switch
            {
                JsonValueKind.Null => null,
                JsonValueKind.True or JsonValueKind.False => value.GetBoolean(),
                JsonValueKind.String => value.GetString(),
                JsonValueKind.Number => Number(value),
                JsonValueKind.Array when value.GetArrayLength() == 0 => Array.Empty<object>(),
                JsonValueKind.Array when value[0].ValueKind == JsonValueKind.String =>
                    value.EnumerateArray().Select(v => v.GetString()).ToArray(),
                JsonValueKind.Array => value.EnumerateArray().Select(Number).ToArray(),
                _ => throw new ArgumentException($"Unsupported parameter: {property.Name}")
            });
        }
        return parameters;
    }

    private static object Number(JsonElement value)
    {
        if (value.TryGetInt32(out var integer)) return integer;
        if (value.TryGetInt64(out var wide)) return wide;
        return value.GetDouble();
    }
}
