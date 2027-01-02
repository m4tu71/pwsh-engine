using System;
using System.Linq;
using System.Management.Automation.Language;
using System.Text.Json.Nodes;

internal static class ScriptAnalyzer
{
    internal static string Analyze(string code)
    {
        var script = Parser.ParseInput(code, out _, out var errors);
        var diagnostics = new JsonArray();
        var parameters = new JsonArray();

        void Report(IScriptExtent extent, string message, string severity = "warning") =>
            diagnostics.Add(new JsonObject
            {
                ["severity"] = severity, ["message"] = message,
                ["line"] = extent.StartLineNumber, ["column"] = extent.StartColumnNumber
            });

        foreach (var error in errors)
            Report(error.Extent, error.Message, "error");
        if (script.DynamicParamBlock is { } dynamicBlock)
            Report(dynamicBlock.Extent, "Dynamic parameters are not analyzed.");

        foreach (var parameter in script.ParamBlock?.Parameters ?? [])
        {
            var item = new JsonObject { ["name"] = parameter.Name.VariablePath.UserPath };
            parameters.Add(item);
            var validation = new JsonObject();
            foreach (var type in parameter.Attributes.OfType<TypeConstraintAst>())
                item["typeName"] = type.TypeName.FullName;
            foreach (var attribute in parameter.Attributes.OfType<AttributeAst>())
            {
                var args = attribute.PositionalArguments;
                switch (AttributeName(attribute))
                {
                    case "PARAMETER":
                        foreach (var arg in attribute.NamedArguments)
                        {
                            if (arg.ArgumentName.Equals("ParameterSetName", StringComparison.OrdinalIgnoreCase))
                                Report(arg.Extent, "Parameter sets are not modeled.");
                        }
                        if (Mandatory(attribute)) item["mandatory"] = true;
                        break;
                    case "VALIDATESET":
                        if (args.All(a => a is StringConstantExpressionAst))
                            validation["values"] = new JsonArray(args.Select(a =>
                                (JsonNode?)JsonValue.Create(((StringConstantExpressionAst)a).Value)).ToArray());
                        else Report(attribute.Extent, "Cannot determine ValidateSet values.");
                        break;
                    case "VALIDATERANGE":
                        if (args.Count == 2 && Number(args[0]) is double min && Number(args[1]) is double max)
                        {
                            validation["min"] = min;
                            validation["max"] = max;
                        }
                        else Report(attribute.Extent, "Cannot determine ValidateRange bounds.");
                        break;
                }
            }
            if (validation.Count > 0) item["validation"] = validation;
            if (parameter.DefaultValue is { } value)
            {
                if (Literal(value, out var literal)) item["defaultValue"] = literal;
                else item["defaultExpression"] = value.Extent.Text;
            }
        }
        return new JsonObject { ["parameters"] = parameters, ["diagnostics"] = diagnostics }.ToJsonString();
    }

    private static string AttributeName(AttributeAst attribute)
    {
        var name = attribute.TypeName.FullName.Split('.').Last().ToUpperInvariant();
        return name.EndsWith("ATTRIBUTE", StringComparison.Ordinal) ? name[..^9] : name;
    }

    private static bool Mandatory(AttributeAst attribute) =>
        attribute.NamedArguments.Any(a => a.ArgumentName.Equals("Mandatory", StringComparison.OrdinalIgnoreCase)
            && (a.ExpressionOmitted || a.Argument is VariableExpressionAst v
                && v.VariablePath.UserPath.Equals("true", StringComparison.OrdinalIgnoreCase)));

    // Leave set-specific requirements to PowerShell's parameter binder.
    internal static string? MissingMandatory(ScriptBlockAst script, Func<string, bool> supplied)
    {
        foreach (var parameter in script.ParamBlock?.Parameters ?? [])
        {
            var name = parameter.Name.VariablePath.UserPath;
            if (!supplied(name) && parameter.Attributes.OfType<AttributeAst>().Any(a =>
                AttributeName(a) == "PARAMETER" && Mandatory(a) &&
                !a.NamedArguments.Any(n => n.ArgumentName.Equals("ParameterSetName", StringComparison.OrdinalIgnoreCase))))
                return name;
        }
        return null;
    }

    private static double? Number(ExpressionAst expression)
    {
        if (expression is ConstantExpressionAst { Value: int or long or double or decimal or float or uint or ulong } c)
        {
            var number = Convert.ToDouble(c.Value);
            if (double.IsFinite(number)) return number;
        }
        return null;
    }

    // Only inspect literal nodes. Never resolve a CLR type, construct an attribute
    // or run a subexpression to obtain a form value.
    private static bool Literal(ExpressionAst expression, out JsonNode? result)
    {
        result = null;
        switch (expression)
        {
            case StringConstantExpressionAst text:
                result = JsonValue.Create(text.Value);
                return true;
            case VariableExpressionAst variable:
                switch (variable.VariablePath.UserPath.ToLowerInvariant())
                {
                    case "true": result = JsonValue.Create(true); return true;
                    case "false": result = JsonValue.Create(false); return true;
                    case "null": return true;
                    default: return false;
                }
            case ArrayExpressionAst array when array.SubExpression.Statements.Count == 0:
                result = new JsonArray();
                return true;
            case ArrayExpressionAst array when array.SubExpression.Statements.Count == 1
                && array.SubExpression.Statements[0] is PipelineAst pipeline
                && pipeline.GetPureExpression() is { } inner:
                if (Literal(inner, out var element))
                {
                    result = element as JsonArray ?? new JsonArray(element);
                    return true;
                }
                return false;
            case ArrayLiteralAst list:
                var items = new JsonArray();
                foreach (var entry in list.Elements)
                {
                    if (!Literal(entry, out var item)) return false;
                    items.Add(item);
                }
                result = items;
                return true;
            default:
                if (Number(expression) is not double number) return false;
                result = JsonValue.Create(number);
                return true;
        }
    }
}
