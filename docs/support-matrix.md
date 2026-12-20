# Support matrix

[日本語版](support-matrix.ja.md)

pwsh-engine 0.1.4 / PowerShell 7.6.11, measured 2026-12-20
by running every probe below in the built engine (Node, one process
per probe so crashes and hangs are isolated). Regenerate with
`npm run probe:support -- --write`. Probe definitions live in
`scripts/probe-definitions.mjs`; raw results in `probe-results.json`.
This file is generated; hand edits are overwritten on regeneration.

Statuses: **verified** = probe succeeded with the expected output;
**error** = probe failed with a PowerShell error and the engine
survived; **crash** = probe trapped the wasm engine (session lost,
the Worker API recovers automatically); **not-supported** =
intentionally unavailable or interactive, not executed;
**untested** = registered but no probe.

Web probes run through a curl-backed HTTP bridge under Node; in the
browser the same cmdlets use synchronous XMLHttpRequest and are
subject to CORS, so browser results can differ for network items.
Interactive behavior (prompts, GUI) cannot be measured this way and
is marked not-supported rather than guessed.

## Summary

- Registered commands: 237 (aliases: 130)
- Cmdlets/functions probed: 237 — verified 177, error 50, crash 6, not-supported 4, untested 0
- Language/.NET/environment/boundary probes: 127 — verified 93, error 22, crash 12, not-supported 0

## Cmdlets and built-in functions

See [cmdlets.md](cmdlets.md) for the full per-command table.

## PowerShell language

| Item | Status | Probe | Notes / observed result |
|---|---|---|---|
| Add-Member ScriptMethod | verified | `$o = [pscustomobject]@{ V = 21 }; $o \| Add-Member ScriptMethod Double { $this.V * 2 }; $o.Double()` |  |
| advanced function pipeline | verified | `function Double-Probe { [CmdletBinding()] param([Parameter(ValueFromPipeline)][int]$X) process { $X * 2 } }; 1..3 \| Double-Probe \| Measure-Object -Sum \| ForEach-Object Sum` |  |
| array slicing/indexing | verified | `$a = 1..5; ($a[-1]).ToString() + ($a[1..2] -join ',')` |  |
| begin/process/end | verified | `1..2 \| ForEach-Object -Begin { $s = 0 } -Process { $s += $_ } -End { $s }` |  |
| calculated property | verified | `[pscustomobject]@{ A = 2 } \| Select-Object @{ Name = 'B'; Expression = { $_.A * 3 } } \| ForEach-Object B` |  |
| class definition | verified | `class ProbeClass { [int]$Value; [int] Double() { return $this.Value * 2 } }; $o = [ProbeClass]::new(); $o.Value = 21; $o.Double()` |  |
| class inheritance | verified | `class ProbeBase { [string] Name() { return 'base' } }; class ProbeDerived : ProbeBase { [string] Name() { return 'derived' } }; [ProbeDerived]::new().Name()` |  |
| closure | verified | `$n = 10; $sb = { $n + 1 }.GetNewClosure(); $n = 99; & $sb` |  |
| deep recursion (bounded) | verified | `function Fib-Probe([int]$n) { if ($n -lt 2) { $n } else { (Fib-Probe ($n-1)) + (Fib-Probe ($n-2)) } }; Fib-Probe 15` |  |
| division by zero | error | `try { 1 / 0; 'no-error' } catch { 'caught: ' + $_.Exception.Message }` | caught: Arg_DivideByZero |
| DSC configuration | error | `try { Invoke-Expression 'configuration ProbeCfg { }' -ErrorAction Stop; 'no-error' } catch { 'caught' }` | DSC is not available. — caught |
| enum definition | verified | `enum ProbeColor { Red; Green; Blue }; [ProbeColor]::Green.ToString() + ':' + [int][ProbeColor]::Blue` |  |
| error stream redirection | verified | `Write-Error 'stream-error' 2> /work/err.txt; (Get-Content /work/err.txt -Raw) -match 'stream-error'` |  |
| foreach/while/do | verified | `$s = 0; foreach ($i in 1..3) { $s += $i }; $j = 0; while ($j -lt 2) { $j++ }; do { $j++ } while ($j -lt 3); "$s,$j"` |  |
| format operator | verified | `'{0:D3}-{1}' -f 7, 'x'` |  |
| function parameters | verified | `function Add-Probe { param([Parameter(Mandatory)][int]$A, [int]$B = 1) $A + $B }; Add-Probe -A 41` |  |
| hashtable ordered | verified | `([ordered]@{ a = 1; b = 2 }).Keys -join ','` |  |
| here-string | verified | `@" line1 line2 "@` |  |
| large pipeline | verified | `(1..10000 \| Measure-Object -Sum).Sum` |  |
| null-conditional | verified | `$o = $null; $o?.Length` | Returns 0 (default int) rather than $null for a null receiver. |
| operators arithmetic | verified | `(7 -shr 1).ToString() + ',' + (5 -band 3) + ',' + ([Math]::Pow(2, 10))` |  |
| operators comparison | verified | `('abc' -like 'a*').ToString() + ('abc' -match '^a').ToString() + (1 -in 1,2).ToString()` |  |
| parse error reporting | error | `try { Invoke-Expression '1 +' -ErrorAction Stop; 'no-error' } catch { 'caught: ' + $_.Exception.GetType().Name }` | Parse errors are reported, not fatal. — caught: ParseException |
| pipeline | verified | `1..3 \| ForEach-Object { $_ * $_ } \| Measure-Object -Sum \| ForEach-Object Sum` |  |
| PSObject.Members | verified | `@([pscustomobject]@{ A = 1 }.PSObject.Members).Count -gt 0` |  |
| PSObject.Methods enumeration | crash | `'x'.PSObject.Methods.Name \| Select-Object -First 1` | Known wasm trap in member resolution. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| PSObject.Properties enumeration | crash | `$x = [pscustomobject]@{ Name = 'a' }; $x.PSObject.Properties.Name` | Known wasm trap in member resolution. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| redirection append | verified | `'a' > /work/redir2.txt; 'b' >> /work/redir2.txt; (Get-Content /work/redir2.txt) -join ','` |  |
| redirection to file | verified | `'redir-value' > /work/redir.txt; Get-Content /work/redir.txt` |  |
| regex -replace/-split | verified | `('a1b2' -replace '\d', '#') + ('x,y' -split ',').Count` |  |
| scriptblock create/invoke | verified | `$sb = [scriptblock]::Create('param($x) $x + 1'); & $sb 41` |  |
| session state across executions (probe-local) | verified | `$probeSessionVar = 42; $probeSessionVar` | Cross-execute() persistence is covered by the smoke tests, not this probe. |
| splatting | verified | `$p = @{ Path = '/work'; ChildPath = 'a.txt' }; Join-Path @p` |  |
| strict mode uninitialized variable | error | `Set-StrictMode -Version Latest; try { $probeUninitializedVar; 'no-error' } catch { 'caught' } finally { Set-StrictMode -Off }` | caught |
| string interpolation | verified | `$name = 'probe'; "hello $name $($name.Length)"` |  |
| switch | verified | `switch (2) { 1 { 'one' } 2 { 'two' } default { 'other' } }` |  |
| ternary and null-coalescing | verified | `($true ? 'yes' : 'no') + ($null ?? 'fallback')` |  |
| trap | verified | `trap { 'trapped'; continue }; Get-Item /work/no-such-file-probe -ErrorAction Stop; 'after'` | Error is reported in the result even though trap handled it. |
| try/catch/finally | verified | `try { throw 'probe-error' } catch { 'caught' } finally { }` |  |
| type conversion | verified | `([int]'42' + [double]'0.5').ToString()` |  |
| unicode text | verified | `'日本語テスト'.Length.ToString() + ':' + '🎉'.Length` |  |
| unknown command | error | `try { Get-NoSuchProbeCommand -ErrorAction Stop; 'no-error' } catch { 'caught: ' + $_.FullyQualifiedErrorId }` | caught: CommandNotFoundException |
| workflow (removed in PS7) | error | `try { Invoke-Expression 'workflow ProbeWf { }' -ErrorAction Stop; 'no-error' } catch { 'caught' }` | Workflows were removed in PowerShell 7. — caught |

## .NET types and APIs

| Item | Status | Probe | Notes / observed result |
|---|---|---|---|
| Assembly.Load(byte[]) | error | `try { [System.Reflection.Assembly]::Load([byte[]](1,2,3)); 'no-error' } catch { 'caught: ' + $_.Exception.GetType().Name }` | Dynamic assembly loading is unavailable. — caught: MethodInvocationException |
| BigInteger | verified | `([System.Numerics.BigInteger]::Pow(2, 64)).ToString()` |  |
| Console.WriteLine | verified | `[System.Console]::WriteLine('console-value'); 'done'` |  |
| Convert Base64 | verified | `[System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('probe'))` |  |
| CultureInfo ja-JP | verified | `[System.Globalization.CultureInfo]::GetCultureInfo('ja-JP').Name` |  |
| DateTime/TimeSpan | verified | `([datetime]'2026-01-01').AddDays(1).ToString('yyyy-MM-dd') + ':' + [timespan]::FromHours(1.5).TotalMinutes` |  |
| decimal arithmetic | verified | `([decimal]'0.1' + [decimal]'0.2').ToString()` |  |
| Dictionary[string,int] | verified | `$d = [System.Collections.Generic.Dictionary[string,int]]::new(); $d['a'] = 1; $d['a']` |  |
| Dns.GetHostEntry | verified | `try { [System.Net.Dns]::GetHostEntry('localhost').HostName } catch { 'caught: ' + $_.Exception.Message }` | false |
| Encoding UTF8 | verified | `[System.Text.Encoding]::UTF8.GetByteCount('日本語')` |  |
| Environment | verified | `[System.Environment]::MachineName.Length -gt 0` |  |
| FileSystemWatcher | verified | `try { $w = [System.IO.FileSystemWatcher]::new('/work'); $w.EnableRaisingEvents = $true; $w.Dispose(); 'done' } catch { 'caught: ' + $_.Exception.Message }` | false |
| generic method via reflection | crash | `$m = [System.Linq.Enumerable].GetMethods() \| Where-Object Name -eq 'Count' \| Select-Object -First 1; $null -ne $m` | Traps the wasm engine. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| Guid | verified | `[guid]::NewGuid().ToString().Length` |  |
| GZipStream | crash | `$ms = [System.IO.MemoryStream]::new(); $gz = [System.IO.Compression.GZipStream]::new($ms, [System.IO.Compression.CompressionMode]::Compress); $b = [System.Text.Encoding]::UTF8.GetBytes('probe'); $gz.Write($b, 0, $b.Length); $gz.Dispose(); $ms.Length -gt 0` | Traps the wasm engine. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| HttpClient construct | verified | `$c = [System.Net.Http.HttpClient]::new(); $null -ne $c; $c.Dispose()` | Construction only; requests go through the engine web cmdlets. |
| IO.Directory | verified | `[System.IO.File]::WriteAllText('/work/dotnet-dir.txt', 'x'); @([System.IO.Directory]::GetFiles('/work', 'dotnet-*.txt')).Count -ge 1` |  |
| IO.File read/write | verified | `[System.IO.File]::WriteAllText('/work/dotnet-io.txt', 'io-value'); [System.IO.File]::ReadAllText('/work/dotnet-io.txt')` |  |
| IO.Path | verified | `[System.IO.Path]::Combine('/work', 'a.txt')` |  |
| IO.Stream/MemoryStream | crash | `$ms = [System.IO.MemoryStream]::new(); $ms.WriteByte(65); $ms.Length` | Traps the wasm engine. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| IPAddress.Parse | verified | `[System.Net.IPAddress]::Parse('127.0.0.1').ToString()` |  |
| JsonDocument | crash | `[System.Text.Json.JsonDocument]::Parse('{"a": 1}').RootElement.GetProperty('a').GetInt32()` | Traps the wasm engine. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| JsonSerializer.Serialize | error | `try { [System.Text.Json.JsonSerializer]::Serialize(@{ a = 1 }); 'no-error' } catch { 'caught: ' + $_.Exception.Message }` | Overload resolution from PowerShell fails; ConvertTo-Json works. — caught: Cannot find an overload for "Serialize" and the argument count: "1". |
| LINQ Enumerable | verified | `[System.Linq.Enumerable]::Sum([int[]](1,2,3))` |  |
| List[int] | verified | `$l = [System.Collections.Generic.List[int]]::new(); $l.Add(3); $l.Add(1); $l.Sort(); $l -join ','` |  |
| Math | verified | `[Math]::Sqrt(144).ToString() + ':' + [Math]::PI.ToString('F2')` |  |
| Newtonsoft.Json | verified | `[Newtonsoft.Json.JsonConvert]::SerializeObject(@{ a = 1 })` |  |
| Process.Start | error | `try { [System.Diagnostics.Process]::Start('echo', 'hi'); 'done' } catch { 'caught: ' + $_.Exception.Message }` | No external processes. — caught: Exception calling "Start" with "2" argument(s): "Process_PlatformNotSupported" |
| Random (seeded) | verified | `[System.Random]::new(42).Next(1, 100) -ge 1` |  |
| RandomNumberGenerator.GetBytes | crash | `[System.Security.Cryptography.RandomNumberGenerator]::GetBytes(16).Length` | Known wasm trap. Get-SecureRandom works. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| reflection over loaded types | crash | `[System.String].GetMethods().Count -gt 0` | Traps the wasm engine. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| Regex | verified | `[regex]::Match('abc123', '\d+').Value + ':' + [regex]::Replace('a1', '\d', '#')` |  |
| SHA256.Create ComputeHash | crash | `$h = [System.Security.Cryptography.SHA256]::Create(); $h.ComputeHash([System.Text.Encoding]::UTF8.GetBytes('x')).Length` | Known wasm trap. Get-FileHash works (different path). — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| SHA256.HashData | crash | `[System.Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData([System.Text.Encoding]::UTF8.GetBytes('x'))).Length` | Known wasm trap. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| Stopwatch | verified | `$sw = [System.Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Milliseconds 10; $sw.Stop(); $sw.ElapsedMilliseconds -ge 0` |  |
| StringBuilder | verified | `$sb = [System.Text.StringBuilder]::new(); [void]$sb.Append('a'); [void]$sb.Append('b'); $sb.ToString()` |  |
| TarWriter construct | crash | `$ms = [System.IO.MemoryStream]::new(); $t = [System.Formats.Tar.TarWriter]::new($ms); $t.Dispose(); 'done'` | Known wasm trap. — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |
| Task.Delay Wait | error | `try { [System.Threading.Tasks.Task]::Delay(10).Wait(); 'done' } catch { 'caught: ' + $_.Exception.Message }` | Async generally does not complete on the single thread. — caught: Exception calling "Wait" with "0" argument(s): "Cannot wait on monitors on this runtime." |
| TcpClient connect | error | `try { $t = [System.Net.Sockets.TcpClient]::new(); $t.Connect('127.0.0.1', 9); 'done' } catch { 'caught: ' + $_.Exception.Message }` | No sockets. — caught: Exception calling ".ctor" with "0" argument(s): "SystemNetSockets_PlatformNotSupported" |
| Thread.Sleep | verified | `[System.Threading.Thread]::Sleep(1); 'slept'` | Blocks the worker thread only. |
| Uri | verified | `([uri]'https://example.com/path?q=1').Host` |  |
| version comparison | verified | `([version]'7.6.11' -gt [version]'7.6.0').ToString()` |  |
| XDocument XML | verified | `[System.Xml.Linq.XDocument]::Parse('<r><a>1</a></r>').Root.Element('a').Value` |  |
| ZipArchive construct | crash | `$ms = [System.IO.MemoryStream]::new(); $z = [System.IO.Compression.ZipArchive]::new($ms, [System.IO.Compression.ZipArchiveMode]::Create); $z.Dispose(); 'done'` | Known wasm trap. Compress-Archive works (engine implementation). — pwsh-engine crashed: RuntimeError: null function or function signature mismatch |

## Providers, drives, environment

| Item | Status | Probe | Notes / observed result |
|---|---|---|---|
| Alias provider | verified | `Set-Alias probeProviderAlias Get-Date; (Get-Item Alias:probeProviderAlias).Definition` |  |
| aliases count | verified | `@(Get-Alias).Count -ge 100` |  |
| binary file roundtrip | verified | `[System.IO.File]::WriteAllBytes('/work/bin.dat', [byte[]](0,1,2,255)); ([System.IO.File]::ReadAllBytes('/work/bin.dat')) -join ','` |  |
| Certificate provider absent | error | `try { Get-ChildItem Cert:\CurrentUser -ErrorAction Stop; 'present' } catch { 'caught' }` | No certificate drive. — caught |
| clipboard via cmdlet | error | `Set-Clipboard 'probe-clip'; Get-Clipboard` | Browser Clipboard API is not bridged; set is a no-op and get returns empty. |
| Env provider read/write | verified | `$env:PROBE_ENV = 'env-value'; (Get-Item Env:PROBE_ENV).Value` |  |
| file timestamps | verified | `Set-Content /work/time.txt 'x'; (Get-Item /work/time.txt).LastWriteTime.Year -ge 2026` |  |
| FileSystem drive root | verified | `(Get-PSDrive '/').Root` |  |
| Function provider | verified | `function Get-ProbeFn { 42 }; (Get-Item Function:Get-ProbeFn).Name` |  |
| hardlink create | error | `Set-Content /work/hard-target.txt 'x'; try { New-Item -ItemType HardLink -Path /work/hard.txt -Target /work/hard-target.txt -Force -ErrorAction Stop; 'created' } catch { 'caught: ' + $_.Exception.Message }` | MEMFS cannot create hard links. — caught: No such file or directory |
| HOME/PSHOME | verified | `$HOME + '\|' + $PSHOME` | HOME is / and PSHOME is empty in the session. |
| host name/version | verified | `(Get-Host).Name + '\|' + (Get-Host).Version.ToString()` |  |
| IsWindows/IsLinux/IsMacOS | verified | `"$IsWindows,$IsLinux,$IsMacOS"` |  |
| large file (1MB) | verified | `[System.IO.File]::WriteAllBytes('/work/big.dat', [byte[]]::new(1048576)); (Get-Item /work/big.dat).Length` |  |
| missing file error | error | `try { Get-Content /work/no-such-probe.txt -ErrorAction Stop; 'no-error' } catch { 'caught: ' + $_.FullyQualifiedErrorId }` | caught: PathNotFound,Microsoft.PowerShell.Commands.GetContentCommand |
| nested directories | verified | `New-Item -ItemType Directory -Path /work/a/b/c -Force \| Out-Null; Set-Content /work/a/b/c/deep.txt 'deep'; Get-Content /work/a/b/c/deep.txt` |  |
| network HTTP 404 handling | error | `try { Invoke-RestMethod https://api.github.com/repos/PowerShell/NoSuchRepoProbe -ErrorAction Stop; 'no-error' } catch { 'caught' }` | Requires network. — caught |
| network HTTP GET (CORS API) | verified | `(Invoke-RestMethod https://api.github.com/repos/PowerShell/PowerShell).full_name` | Requires network; in the browser subject to CORS. |
| network SkipHttpErrorCheck | verified | `(Invoke-WebRequest https://api.github.com/repos/PowerShell/NoSuchRepoProbe -SkipHttpErrorCheck).StatusCode` | Requires network. |
| PSVersionTable | verified | `$PSVersionTable.PSVersion.ToString() + '\|' + $PSVersionTable.PSEdition` |  |
| read-only attribute | error | `Set-Content /work/ro.txt 'x'; Set-ItemProperty /work/ro.txt -Name IsReadOnly -Value $true; try { Set-Content /work/ro.txt 'y' -ErrorAction Stop; 'written' } catch { 'caught' }` | Writing a read-only file errors as expected. — caught |
| Registry provider absent | error | `try { Get-Item HKLM:\Software -ErrorAction Stop; 'present' } catch { 'caught' }` | No registry drive. — caught |
| relative paths | verified | `Set-Location /work; Set-Content ./rel.txt 'rel-value'; Get-Content rel.txt` |  |
| symlink create/read | verified | `Set-Content /work/link-target.txt 'link-value'; New-Item -ItemType SymbolicLink -Path /work/link.txt -Target /work/link-target.txt -Force \| Out-Null; Get-Content /work/link.txt` |  |
| Temp drive | verified | `Set-Content Temp:/probe-temp.txt 'temp-value'; Get-Content Temp:/probe-temp.txt` |  |
| unix-style aliases | verified | `Set-Content /work/alias-cat.txt 'cat-value'; cat /work/alias-cat.txt` |  |
| Variable provider | verified | `$probeProviderVar = 42; (Get-Item Variable:probeProviderVar).Value` |  |
| wildcard paths | verified | `Set-Content /work/wild1.txt '1'; Set-Content /work/wild2.txt '2'; @(Get-ChildItem /work/wild*.txt).Count` |  |
| working directory starts at /work | verified | `(Get-Location).Path` |  |

## Error and boundary conditions

| Item | Status | Probe | Notes / observed result |
|---|---|---|---|
| ConvertTo-Json depth limit | verified | `$a = @{ v = 1 }; 1..10 \| ForEach-Object { $a = @{ next = $a } }; try { $a \| ConvertTo-Json -Depth 2 -WarningAction SilentlyContinue \| Out-Null; 'done' } catch { 'caught' }` |  |
| deep nesting | verified | `$a = @{ v = 1 }; 1..50 \| ForEach-Object { $a = @{ next = $a } }; $d = 0; $c = $a; while ($c.next) { $c = $c.next; $d++ }; $d` |  |
| empty array | verified | `@().Count` |  |
| empty input | verified | `''; 'done'` |  |
| integer overflow | verified | `([int]::MaxValue + 1).GetType().Name` |  |
| invalid JSON | error | `try { '{invalid' \| ConvertFrom-Json -ErrorAction Stop; 'no-error' } catch { 'caught' }` | caught |
| invalid regex | error | `try { 'x' -match '['; 'no-error' } catch { 'caught' }` | caught |
| mandatory parameter missing (non-interactive) | error | `try { function Probe-Mandatory { param([Parameter(Mandatory)][string]$X) $X }; Probe-Mandatory -ErrorAction Stop; 'no-error' } catch { 'caught' }` | Must error instead of prompting. — caught |
| null pipeline | verified | `$null \| ForEach-Object { 'x' }; 'done'` |  |
| parameter validation error | error | `try { Get-Date -Format -ErrorAction Stop; 'no-error' } catch { 'caught' }` | caught |
| very long string | verified | `('x' * 100000).Length` |  |

## Not registered

Checked with `Get-Command`; these are absent:

- Get-Service
- Get-CimInstance
- Get-WinEvent
- Get-NetAdapter
- Resolve-DnsName
- Get-ComputerInfo
- Get-ScheduledTask
- New-SelfSignedCertificate
- Get-Volume
- Get-Disk
- Start-ThreadJob
- Install-Module
- Find-Module
