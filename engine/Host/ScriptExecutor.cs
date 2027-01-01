using System;
using System.Collections.Generic;
using System.Management.Automation;
using System.Management.Automation.Language;
using System.Text;

internal static class ScriptExecutor
{
    internal static string Execute(RunspaceSession session, string code, string? parameters = null)
    {
        var output = new StringBuilder();
        var errors = new StringBuilder();
        var warnings = new StringBuilder();
        var errorDetails = new List<string>();
        bool hadErrors = false;

        void AddError(ErrorRecord record)
        {
            hadErrors = true;
            errors.AppendLine(ExecutionJson.FormatError(record));
            errorDetails.Add(ExecutionJson.ErrorDetailJson(record));
        }

        try
        {
            using var ps = PowerShell.Create();
            ps.Runspace = session.GetRunspace();
            ps.AddScript(code);
            if (parameters is not null)
            {
                var arguments = ParameterConverter.Read(parameters);
                var script = Parser.ParseInput(code, out _, out var syntaxErrors);
                if (syntaxErrors.Length > 0) throw new ParseException(syntaxErrors);
                if (ScriptAnalyzer.MissingMandatory(script, arguments.ContainsKey) is { } missing)
                {
                    AddError(new ErrorRecord(new ArgumentException($"Missing mandatory parameter: {missing}"),
                        "MissingMandatoryParameter", ErrorCategory.InvalidArgument, missing));
                    return ExecutionJson.Serialize(output, errors, warnings, hadErrors, errorDetails);
                }
                foreach (var (name, value) in arguments) ps.AddParameter(name, value);
            }
            ps.AddCommand("Out-String").AddParameter("Width", 120);

            var results = ps.Invoke();
            foreach (var result in results)
            {
                output.Append(result?.ToString());
            }

            hadErrors = ps.HadErrors;
            foreach (var error in ps.Streams.Error)
            {
                AddError(error);
            }
            foreach (var warning in ps.Streams.Warning)
            {
                warnings.AppendLine(warning.ToString());
            }
            foreach (var info in ps.Streams.Information)
            {
                output.AppendLine(info.ToString());
            }
            foreach (var verbose in ps.Streams.Verbose)
            {
                output.AppendLine(verbose.ToString());
            }
            foreach (var debug in ps.Streams.Debug)
            {
                output.AppendLine(debug.ToString());
            }
        }
        catch (ParseException ex)
        {
            foreach (var parseError in ex.Errors)
            {
                hadErrors = true;
                errors.AppendLine(parseError.Message);
                errorDetails.Add(ExecutionJson.ErrorDetailJson(parseError));
            }
        }
        catch (RuntimeException ex) when (ex.ErrorRecord is not null)
        {
            AddError(ex.ErrorRecord);
        }
        catch (Exception ex)
        {
            hadErrors = true;
            errors.AppendLine(ex.Message);
            errorDetails.Add(ExecutionJson.ErrorDetailJson(ex));
        }

        return ExecutionJson.Serialize(output, errors, warnings, hadErrors, errorDetails);
    }
}
