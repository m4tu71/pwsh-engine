using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

internal static class VirtualFileSystem
{
    private const string Root = "/work";
    private const int MaxBytes = 16 * 1024 * 1024;

    private sealed class FileError(string code) : IOException(code) { }

    // Check every component before following it, including links created
    // by PowerShell. This API does not sandbox the runspace itself.
    private static string Resolve(string path)
    {
        if (string.IsNullOrEmpty(path) || !path.StartsWith('/') ||
            path.Contains('\\') || path.Any(char.IsControl) ||
            Encoding.UTF8.GetByteCount(path) > 4095)
            throw new FileError("EINVAL");

        var parts = path.Split('/', StringSplitOptions.RemoveEmptyEntries)
            .Where(part => part != ".").ToArray();
        if (parts.Length == 0 || parts[0] != "work" ||
            parts.Any(part => part == ".." || Encoding.UTF8.GetByteCount(part) > 255))
            throw new FileError("EINVAL");

        var current = "";
        foreach (var part in parts)
        {
            current += "/" + part;
            try
            {
                if (File.GetAttributes(current).HasFlag(FileAttributes.ReparsePoint))
                    throw new FileError("EINVAL");
            }
            catch (FileNotFoundException) { break; }
            catch (DirectoryNotFoundException) { break; }
        }
        Directory.CreateDirectory(Root);
        return "/" + string.Join('/', parts);
    }

    private static void CheckSize(long size)
    {
        if (size > MaxBytes) throw new FileError("EFBIG");
    }

    private static T Guard<T>(Func<T> action)
    {
        try { return action(); }
        catch (Exception error)
        {
            var code = error switch
            {
                FileNotFoundException or DirectoryNotFoundException => "ENOENT",
                PathTooLongException or ArgumentException => "EINVAL",
                FileError => error.Message,
                IOException { HResult: 28 } => "ENOSPC",
                _ => "EIO",
            };
            throw new IOException($"pwsh-fs:{code}: {error.Message}", error);
        }
    }

    internal static void WriteFile(string path, byte[] data) => Guard(() =>
    {
        path = Resolve(path);
        CheckSize(data.Length);
        if (Directory.Exists(path)) throw new FileError("EISDIR");
        File.WriteAllBytes(path, data);
        return true;
    });

    internal static byte[] ReadFile(string path) => Guard(() =>
    {
        path = Resolve(path);
        if (Directory.Exists(path)) throw new FileError("EISDIR");
        CheckSize(new FileInfo(path).Length);
        return File.ReadAllBytes(path);
    });

    private static object Entry(string path)
    {
        var attributes = File.GetAttributes(path);
        if (attributes.HasFlag(FileAttributes.ReparsePoint)) throw new FileError("EINVAL");
        bool directory = attributes.HasFlag(FileAttributes.Directory);
        return new
        {
            name = Path.GetFileName(path), path,
            size = directory ? 0 : new FileInfo(path).Length,
            type = directory ? "directory" : "file",
        };
    }

    internal static string Metadata(string operation, string path) => Guard(() =>
    {
        path = Resolve(path);
        switch (operation)
        {
            case "mkdir":
                Directory.CreateDirectory(path);
                break;
            case "list":
                if (File.Exists(path)) throw new FileError("ENOTDIR");
                return JsonSerializer.Serialize(Directory.EnumerateFileSystemEntries(path)
                    .Order(StringComparer.Ordinal).Select(Entry));
            case "stat":
                return JsonSerializer.Serialize(Entry(path));
            case "remove":
                if (path == Root) throw new FileError("EINVAL");
                if (File.GetAttributes(path).HasFlag(FileAttributes.Directory))
                    Directory.Delete(path);
                else
                    File.Delete(path);
                break;
            default:
                throw new FileError("EINVAL");
        }
        return "";
    });
}
