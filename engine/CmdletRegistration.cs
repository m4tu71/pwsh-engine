using System;
using System.Collections.Generic;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using System.Reflection;

internal sealed record CmdletFeature(string Id, Action<CmdletRegistration> Register);

internal sealed class CmdletRegistration(InitialSessionState state, string featureId)
{
    internal static void Apply(InitialSessionState state, CmdletFeature[] features)
    {
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var feature in features)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(feature.Id);
            if (!ids.Add(feature.Id))
                throw new InvalidOperationException($"Duplicate feature '{feature.Id}'.");
            feature.Register(new CmdletRegistration(state, feature.Id));
        }
    }

    internal void Add(string name, Type type, string module)
    {
        if (state.Commands[name].Count != 0)
            throw new InvalidOperationException($"{featureId}: command '{name}' already exists.");
        state.Commands.Add(CreateEntry(name, type, module));
    }

    internal void Replace(string name, Type expected, Type replacement, string module)
    {
        var matches = state.Commands[name];
        var current = matches.Count == 1 ? matches[0] as SessionStateCmdletEntry : null;
        if (current == null ||
            current.ImplementingType != expected ||
            !string.Equals(current.PSSnapIn?.Name, module, StringComparison.OrdinalIgnoreCase))
        {
            var actual = current != null
                ? $"{current.ImplementingType.FullName} from '{current.PSSnapIn?.Name}'"
                : $"{matches.Count} matching command(s), no unique cmdlet";
            throw new InvalidOperationException(
                $"{featureId}: expected one '{name}' cmdlet from '{module}' implemented by {expected.FullName}, " +
                $"found {actual}.");
        }

        var entry = CreateEntry(name, replacement, module);
        state.Commands.Remove(name, current);
        state.Commands.Add(entry);
    }

    private static SessionStateCmdletEntry CreateEntry(string name, Type type, string module)
    {
        var entry = new SessionStateCmdletEntry(name, type, null);
        var setSnapIn = typeof(SessionStateCmdletEntry).GetMethod(
            "SetPSSnapIn", BindingFlags.Instance | BindingFlags.NonPublic)
            ?? throw new MissingMethodException(nameof(SessionStateCmdletEntry), "SetPSSnapIn");
        setSnapIn.Invoke(entry, [CreateSnapIn(module, type.Assembly.GetName().Name!)]);
        return entry;
    }

    internal static object CreateSnapIn(string module, string assembly)
    {
        var snapInType = typeof(PowerShell).Assembly.GetType(
            "System.Management.Automation.PSSnapInInfo", throwOnError: true);
        var empty = new System.Collections.ObjectModel.Collection<string>();
        return Activator.CreateInstance(
            snapInType!, BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public,
            null,
            new object?[]
            {
                module, true, "/", assembly, module,
                new Version(7, 6), new Version(7, 6), empty, empty, null, null,
            },
            null)!;
    }
}
