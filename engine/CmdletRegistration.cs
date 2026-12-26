using System;
using System.Management.Automation;
using System.Management.Automation.Runspaces;

namespace ExtraCmdlets
{
    internal static class CmdletRegistration
    {
        internal static void Add(InitialSessionState iss, string name, Type type, string module)
        {
            var entry = new SessionStateCmdletEntry(name, type, null);
            try
            {
                var snapInType = typeof(PowerShell).Assembly.GetType(
                    "System.Management.Automation.PSSnapInInfo");
                var empty = new System.Collections.ObjectModel.Collection<string>();
                var snapIn = Activator.CreateInstance(
                    snapInType!,
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public,
                    null,
                    new object?[]
                    {
                        module, true, "/", "PwshEngine", module,
                        new Version(7, 6), new Version(7, 6), empty, empty, null, null,
                    },
                    null);
                entry.GetType().GetMethod(
                    "SetPSSnapIn",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)
                    ?.Invoke(entry, new[] { snapIn });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"extra cmdlet {name} snap-in failed: " + ex.Message);
            }
            iss.Commands.Add(entry);
        }
    }
}
