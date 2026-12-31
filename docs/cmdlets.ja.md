# 対応コマンドレット

[English](cmdlets.md)

pwsh-engine 0.1.4 / PowerShell 7.6.11、2026-12-31実測。
`npm run probe:support -- --write` で生成され、下の各プローブを
ビルド済みエンジンで1プローブ1プロセスで実行する。状態の定義と
言語／.NET／環境の表は [support-matrix.ja.md](support-matrix.ja.md) を参照。
このファイルは生成物で、手書き編集は再生成で消える。
表の行（プローブコード、状態、備考／実測結果）は英語版と共通で、
備考と実測結果は英語のまま。

登録コマンド237件中、verified 177件、error 56件（エンジンは生存）、crash 0件（セッション消失、Worker APIが復旧）、not-supported 4件、untested 0件。

| コマンドレット | 状態 | プローブ | 備考／実測結果（英語） |
|---|---|---|---|
| Add-Content | verified | `Set-Content /work/add.txt 'a'; Add-Content /work/add.txt 'b'; (Get-Content /work/add.txt) -join ','` | Microsoft.PowerShell.Management |
| Add-History | verified | `Add-History -InputObject (Get-History -Count 1) -ErrorAction SilentlyContinue; 'done'` | Microsoft.PowerShell.Core |
| Add-Member | verified | `$o = [pscustomobject]@{ A = 1 }; $o \| Add-Member NoteProperty B 2; $o.B` | Microsoft.PowerShell.Utility |
| Add-Type | error | `Add-Type -TypeDefinition 'public class ProbeType { public static int Value() { return 42; } }'; [ProbeType]::Value()` | Microsoft.PowerShell.Utility; Reflection emit is unavailable in browser-wasm. — Argument 'Add-Type' is not recognized as a cmdlet: Could not load type of field 'Microsoft.PowerShell.Commands.AddTypeCommand:s_autoReferencedAssemblies' (16) due to: Could not load file or assembly 'Microsoft.CodeAnalysis, Version=5.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35' or one of its dependencies. |
| cd.. | verified | `Set-Location /work; cd..; (Get-Location).Path` |  |
| cd\ | verified | `Set-Location /work; cd\; (Get-Location).Path` |  |
| cd~ | verified | `cd~; (Get-Location).Path` |  |
| Clear-Content | verified | `Set-Content /work/clear.txt 'x'; Clear-Content /work/clear.txt; @(Get-Content /work/clear.txt).Count` | Microsoft.PowerShell.Management |
| Clear-History | verified | `Clear-History; 'done'` | Microsoft.PowerShell.Core |
| Clear-Host | error | `try { Clear-Host -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Built-in function shells out to external 'clear', which does not exist. — caught: The expression after '&' in a pipeline element produced an object that was not valid. It must result in a command name, a script block, or a CommandInfo object. |
| Clear-Item | verified | `$env:PROBE_CLEAR = 'x'; Clear-Item Env:PROBE_CLEAR; [string]::IsNullOrEmpty($env:PROBE_CLEAR)` | Microsoft.PowerShell.Management |
| Clear-ItemProperty | error | `Set-Content /work/cip.txt 'x'; try { Clear-ItemProperty /work/cip.txt -Name IsReadOnly -ErrorAction Stop; 'cleared' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; FileSystem provider properties are mostly read-only here. — caught: The property cannot be cleared because the property is not supported. Only the Attributes property can be cleared. |
| Clear-Variable | verified | `$probeClear = 1; Clear-Variable probeClear; $null -eq $probeClear` | Microsoft.PowerShell.Utility |
| Compare-Object | verified | `(Compare-Object @(1,2) @(2,3)).Count` | Microsoft.PowerShell.Utility |
| Compress-Archive | verified | `Set-Content /work/arc-probe.txt 'arc-value'; Compress-Archive -Path /work/arc-probe.txt -DestinationPath /work/arc-probe.zip -Force; (Get-Item /work/arc-probe.zip).Length -gt 0` | Microsoft.PowerShell.Archive; Engine implementation (Microsoft.PowerShell.Archive is not in the SDK). |
| Convert-Path | verified | `Convert-Path /work` | Microsoft.PowerShell.Management |
| ConvertFrom-CliXml | verified | `((@{ a = 1 } \| ConvertTo-CliXml) \| ConvertFrom-CliXml).a` | Microsoft.PowerShell.Utility |
| ConvertFrom-Csv | verified | `("A`n1" \| ConvertFrom-Csv).A` | Microsoft.PowerShell.Utility |
| ConvertFrom-Json | verified | `('{"a": 1}' \| ConvertFrom-Json).a` | Microsoft.PowerShell.Utility |
| ConvertFrom-Markdown | verified | `(ConvertFrom-Markdown -InputObject '# Title').Html -match 'Title'` | Microsoft.PowerShell.Utility |
| ConvertFrom-SecureString | verified | `$s = ConvertTo-SecureString 'secret' -AsPlainText -Force; (ConvertFrom-SecureString $s -AsPlainText)` | Microsoft.PowerShell.Security |
| ConvertFrom-StringData | verified | `(ConvertFrom-StringData 'a=1').a` | Microsoft.PowerShell.Utility |
| ConvertTo-CliXml | verified | `(@{ a = 1 } \| ConvertTo-CliXml) -match 'Objs'` | Microsoft.PowerShell.Utility |
| ConvertTo-Csv | verified | `[pscustomobject]@{ A = 1 } \| ConvertTo-Csv -NoTypeInformation` | Microsoft.PowerShell.Utility |
| ConvertTo-Html | verified | `[pscustomobject]@{ A = 1 } \| ConvertTo-Html -Fragment` | Microsoft.PowerShell.Utility |
| ConvertTo-Json | verified | `@{ a = 1 } \| ConvertTo-Json -Compress` | Microsoft.PowerShell.Utility |
| ConvertTo-SecureString | verified | `('secret' \| ConvertTo-SecureString -AsPlainText -Force).Length` | Microsoft.PowerShell.Security |
| ConvertTo-Xml | verified | `([pscustomobject]@{ A = 1 } \| ConvertTo-Xml -As String) -match 'Property'` | Microsoft.PowerShell.Utility |
| Copy-Item | verified | `Set-Content /work/copy-src.txt 'x'; Copy-Item /work/copy-src.txt /work/copy-dst.txt; Test-Path /work/copy-dst.txt` | Microsoft.PowerShell.Management |
| Copy-ItemProperty | error | `try { Copy-ItemProperty -Path /work -Destination / -Name Name -ErrorAction Stop; 'copied' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Cannot use interface. The IDynamicPropertyCmdletProvider interface is not implemented by this provider. |
| Debug-Job | error | `try { Debug-Job -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; No jobs exist; also no debugger UI. — caught: Cannot find job with id 9999. |
| Debug-Process | error | `try { Debug-Process -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Process_PlatformNotSupported |
| Debug-Runspace | error | `try { Debug-Runspace -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility — caught: ArgumentNull_Generic Arg_ParamName_Name, No Runspace was found. |
| Disable-ExperimentalFeature | verified | `$f = (Get-ExperimentalFeature \| Select-Object -First 1).Name; if ($f) { Disable-ExperimentalFeature $f -ErrorAction SilentlyContinue }; 'done'` | Microsoft.PowerShell.Core |
| Disable-PSBreakpoint | verified | `$bp = Set-PSBreakpoint -Variable probeBpVar -Mode Write; Disable-PSBreakpoint -Id $bp.Id; (Get-PSBreakpoint -Id $bp.Id).Enabled; Remove-PSBreakpoint -Id $bp.Id` | Microsoft.PowerShell.Utility |
| Disable-RunspaceDebug | verified | `Disable-RunspaceDebug -Runspace (Get-Runspace \| Select-Object -First 1); 'done'` | Microsoft.PowerShell.Utility |
| Enable-ExperimentalFeature | verified | `$f = (Get-ExperimentalFeature \| Select-Object -First 1).Name; if ($f) { Enable-ExperimentalFeature $f -ErrorAction SilentlyContinue }; 'done'` | Microsoft.PowerShell.Core |
| Enable-PSBreakpoint | verified | `$bp = Set-PSBreakpoint -Variable probeBpVar2 -Mode Write; Disable-PSBreakpoint -Id $bp.Id; Enable-PSBreakpoint -Id $bp.Id; (Get-PSBreakpoint -Id $bp.Id).Enabled; Remove-PSBreakpoint -Id $bp.Id` | Microsoft.PowerShell.Utility |
| Enable-RunspaceDebug | verified | `Enable-RunspaceDebug -Runspace (Get-Runspace \| Select-Object -First 1); Disable-RunspaceDebug -Runspace (Get-Runspace \| Select-Object -First 1); 'done'` | Microsoft.PowerShell.Utility |
| Enter-PSHostProcess | error | `try { Enter-PSHostProcess -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; No other host process exists. — caught: Process_PlatformNotSupported |
| Enter-PSSession | error | `try { Enter-PSSession -ComputerName localhost -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; Remoting is unavailable. — caught: TypeInitialization_Type, System.Management.Automation.Remoting.Client.WSManClientSessionTransportManager |
| exec | error | `try { exec { 'exec-value' } } catch { 'caught: ' + $_.Exception.Message }` | Runs an external executable; none exist. — caught: Command ' 'exec-value' ' was not found. The specified command must be an executable. |
| Exit-PSHostProcess | error | `try { Exit-PSHostProcess -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: Arg_NotImplementedException |
| Exit-PSSession | error | `try { Exit-PSSession -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: Arg_NotImplementedException |
| Expand-Archive | verified | `Set-Content /work/arc-probe.txt 'arc-value'; Compress-Archive -Path /work/arc-probe.txt -DestinationPath /work/arc-probe.zip -Force; Expand-Archive -Path /work/arc-probe.zip -DestinationPath /work/arc-extracted -Force; Get-Content /work/arc-extracted/arc-probe.txt` | Microsoft.PowerShell.Archive; Engine implementation (Microsoft.PowerShell.Archive is not in the SDK). |
| Export-Alias | verified | `Export-Alias /work/aliases.txt; Test-Path /work/aliases.txt` | Microsoft.PowerShell.Utility |
| Export-Clixml | verified | `@{ a = 1 } \| Export-Clixml /work/out.xml; Test-Path /work/out.xml` | Microsoft.PowerShell.Utility |
| Export-Csv | verified | `[pscustomobject]@{ A = 1 } \| Export-Csv /work/out.csv -NoTypeInformation; Get-Content /work/out.csv` | Microsoft.PowerShell.Utility |
| Export-FormatData | verified | `Get-FormatData \| Export-FormatData -Path /work/format.ps1xml; Test-Path /work/format.ps1xml` | Microsoft.PowerShell.Utility |
| Export-ModuleMember | error | `try { Export-ModuleMember -Function Get-Date -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; Only valid inside a module. — caught: The Export-ModuleMember cmdlet can only be called from inside a module. |
| Export-PSSession | error | `try { $s = New-PSSession -ErrorAction Stop; Export-PSSession -Session $s -OutputModule /work/probe-session -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; New-PSSession fails before the target command. — caught: TypeInitialization_Type, System.Management.Automation.Remoting.Client.WSManClientSessionTransportManager |
| ForEach-Object | verified | `1..3 \| ForEach-Object { $_ * 2 }` | Microsoft.PowerShell.Core |
| Format-Custom | verified | `[pscustomobject]@{ A = 1 } \| Format-Custom \| Out-String` | Microsoft.PowerShell.Utility |
| Format-Hex | verified | `('AB' \| Format-Hex \| Out-String) -match '41 42'` | Microsoft.PowerShell.Utility |
| Format-List | verified | `[pscustomobject]@{ A = 1 } \| Format-List \| Out-String` | Microsoft.PowerShell.Utility |
| Format-Table | verified | `[pscustomobject]@{ A = 1 } \| Format-Table \| Out-String` | Microsoft.PowerShell.Utility |
| Format-Wide | verified | `1..3 \| Format-Wide \| Out-String` | Microsoft.PowerShell.Utility |
| Get-Alias | verified | `Set-Alias probeAlias Get-Date; (Get-Alias probeAlias).Definition` | Microsoft.PowerShell.Utility |
| Get-AuthenticodeSignature | error | `Set-Content /work/sig.txt 'x'; try { (Get-AuthenticodeSignature /work/sig.txt).Status } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Security — caught: WinVerifyTrust |
| Get-ChildItem | verified | `@(Get-ChildItem /).Count -ge 1` | Microsoft.PowerShell.Management |
| Get-Clipboard | error | `Set-Clipboard 'probe-clip'; Get-Clipboard` | Microsoft.PowerShell.Management; No OS clipboard and the browser Clipboard API is not bridged; set is a no-op and get returns empty. |
| Get-CmsMessage | error | `try { Get-CmsMessage -Content 'not-cms' -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Security — caught: Cannot unprotect message. The input contained no encrypted content. |
| Get-Command | verified | `(Get-Command Get-ChildItem).Name` | Microsoft.PowerShell.Core |
| Get-Content | verified | `Set-Content /work/probe-content.txt 'hello-content'; Get-Content /work/probe-content.txt` | Microsoft.PowerShell.Management |
| Get-Credential | not-supported | `—` | Microsoft.PowerShell.Security; Interactive credential prompt; host has no prompt UI. |
| Get-Culture | verified | `(Get-Culture).Name -is [string]` | Microsoft.PowerShell.Utility |
| Get-Date | verified | `Get-Date -Format yyyy` | Microsoft.PowerShell.Utility |
| Get-Error | verified | `Get-Error -Newest 1 \| Out-String` | Microsoft.PowerShell.Utility |
| Get-Event | verified | `@(Get-Event -ErrorAction SilentlyContinue).Count -ge 0` | Microsoft.PowerShell.Utility |
| Get-EventSubscriber | verified | `@(Get-EventSubscriber).Count -ge 0` | Microsoft.PowerShell.Utility |
| Get-ExecutionPolicy | verified | `(Get-ExecutionPolicy).ToString().Length -gt 0` | Microsoft.PowerShell.Security |
| Get-ExperimentalFeature | verified | `@(Get-ExperimentalFeature).Count -ge 0` | Microsoft.PowerShell.Core |
| Get-FileHash | verified | `Set-Content /work/hash.txt 'x' -NoNewline; (Get-FileHash /work/hash.txt).Hash.Length` | Microsoft.PowerShell.Utility |
| Get-FormatData | verified | `@(Get-FormatData).Count -ge 0` | Microsoft.PowerShell.Utility |
| Get-Help | verified | `(Get-Help Get-ChildItem).Name` | Microsoft.PowerShell.Core; Syntax help only; no help content files are shipped. |
| Get-History | verified | `@(Get-History).Count -ge 0` | Microsoft.PowerShell.Core |
| Get-Host | verified | `(Get-Host).Name` | Microsoft.PowerShell.Utility |
| Get-Item | verified | `(Get-Item /work).Name` | Microsoft.PowerShell.Management |
| Get-ItemProperty | verified | `(Get-ItemProperty /work).PSChildName` | Microsoft.PowerShell.Management |
| Get-ItemPropertyValue | verified | `(Get-ItemPropertyValue /work -Name Name)` | Microsoft.PowerShell.Management |
| Get-Job | verified | `@(Get-Job).Count` | Microsoft.PowerShell.Core |
| Get-Location | verified | `(Get-Location).Path` | Microsoft.PowerShell.Management |
| Get-MarkdownOption | verified | `(Get-MarkdownOption) -ne $null` | Microsoft.PowerShell.Utility |
| Get-Member | verified | `('x' \| Get-Member -Name Length).Name` | Microsoft.PowerShell.Utility |
| Get-Module | verified | `@(Get-Module).Count -ge 0` | Microsoft.PowerShell.Core |
| Get-PfxCertificate | error | `try { Get-PfxCertificate -FilePath /work/none.pfx -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Security — caught: Command cannot find any of the specified files. |
| Get-Process | error | `try { @(Get-Process -ErrorAction Stop).Count } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; No OS processes in browser-wasm. — caught: Process_PlatformNotSupported |
| Get-PSBreakpoint | verified | `@(Get-PSBreakpoint).Count -ge 0` | Microsoft.PowerShell.Utility |
| Get-PSCallStack | verified | `@(Get-PSCallStack).Count -ge 1` | Microsoft.PowerShell.Utility |
| Get-PSDrive | verified | `(Get-PSDrive \| Where-Object Name -eq '/').Name` | Microsoft.PowerShell.Management |
| Get-PSHostProcessInfo | verified | `try { @(Get-PSHostProcessInfo -ErrorAction Stop).Count } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core |
| Get-PSProvider | verified | `(Get-PSProvider FileSystem).Name` | Microsoft.PowerShell.Management |
| Get-PSSession | verified | `@(Get-PSSession).Count` | Microsoft.PowerShell.Core |
| Get-PSSubsystem | verified | `@(Get-PSSubsystem).Count -ge 0` | Microsoft.PowerShell.Core |
| Get-Random | verified | `Get-Random -Minimum 1 -Maximum 2` | Microsoft.PowerShell.Utility |
| Get-Runspace | verified | `@(Get-Runspace).Count -ge 1` | Microsoft.PowerShell.Utility |
| Get-RunspaceDebug | verified | `(Get-RunspaceDebug -Runspace (Get-Runspace \| Select-Object -First 1)) -ne $null` | Microsoft.PowerShell.Utility |
| Get-SecureRandom | verified | `Get-SecureRandom -Minimum 1 -Maximum 2` | Microsoft.PowerShell.Utility |
| Get-TimeZone | verified | `(Get-TimeZone).Id -is [string]` | Microsoft.PowerShell.Management |
| Get-TraceSource | verified | `@(Get-TraceSource).Count -ge 0` | Microsoft.PowerShell.Utility |
| Get-TypeData | verified | `@(Get-TypeData).Count -ge 0` | Microsoft.PowerShell.Utility |
| Get-UICulture | verified | `(Get-UICulture).Name -is [string]` | Microsoft.PowerShell.Utility |
| Get-Unique | verified | `(1,1,2 \| Get-Unique) -join ','` | Microsoft.PowerShell.Utility |
| Get-Uptime | verified | `try { (Get-Uptime -ErrorAction Stop).TotalSeconds -ge 0 } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility |
| Get-Variable | verified | `$probeVar = 42; (Get-Variable probeVar).Value` | Microsoft.PowerShell.Utility |
| Get-Verb | verified | `(Get-Verb Get).Verb` | Microsoft.PowerShell.Utility |
| Group-Object | verified | `('a','a','b' \| Group-Object \| Sort-Object Count -Descending)[0].Count` | Microsoft.PowerShell.Utility |
| help | verified | `(help Get-ChildItem \| Out-String) -match 'Get-ChildItem'` |  |
| Import-Alias | verified | `Set-Alias probeImp Get-Date; Export-Alias /work/imp-alias.txt -Force; Remove-Alias probeImp; Import-Alias /work/imp-alias.txt -Force; (Get-Alias probeImp).Definition` | Microsoft.PowerShell.Utility |
| Import-Clixml | verified | `@{ a = 1 } \| Export-Clixml /work/in.xml; (Import-Clixml /work/in.xml).a` | Microsoft.PowerShell.Utility |
| Import-Csv | verified | `[pscustomobject]@{ A = 1 } \| Export-Csv /work/in.csv -NoTypeInformation; (Import-Csv /work/in.csv).A` | Microsoft.PowerShell.Utility |
| Import-LocalizedData | verified | `New-Item -ItemType Directory -Path /work/en-US -Force \| Out-Null; Set-Content /work/en-US/probe.psd1 '@{ msg = "hello" }'; (Import-LocalizedData -BaseDirectory /work -FileName probe.psd1 -UICulture en-US).msg` | Microsoft.PowerShell.Utility |
| Import-Module | verified | `Set-Content /work/probe-mod.psm1 'function Get-ProbeValue { 42 }'; Import-Module /work/probe-mod.psm1; Get-ProbeValue` | Microsoft.PowerShell.Core |
| Import-PowerShellDataFile | verified | `Set-Content /work/data.psd1 '@{ a = 1 }'; (Import-PowerShellDataFile /work/data.psd1).a` | Microsoft.PowerShell.Utility |
| Import-PSSession | error | `try { $s = New-PSSession -ErrorAction Stop; Import-PSSession -Session $s -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; New-PSSession fails before the target command. — caught: TypeInitialization_Type, System.Management.Automation.Remoting.Client.WSManClientSessionTransportManager |
| Invoke-Command | verified | `Invoke-Command -ScriptBlock { 1 + 1 }` | Microsoft.PowerShell.Core; Local script blocks only; remoting is unavailable. |
| Invoke-Expression | verified | `Invoke-Expression '1 + 1'` | Microsoft.PowerShell.Utility |
| Invoke-History | error | `try { Invoke-History -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: Cannot locate the history for Id 9999. |
| Invoke-Item | error | `Set-Content /work/invoke.txt 'x'; try { Invoke-Item /work/invoke.txt -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; No OS shell association. — caught: Process_PlatformNotSupported |
| Invoke-RestMethod | verified | `(Invoke-RestMethod https://example.com) -match 'Example Domain'` | Microsoft.PowerShell.Utility; Engine replacement via synchronous XMLHttpRequest; subject to CORS in the browser. Probe requires network access. |
| Invoke-WebRequest | verified | `(Invoke-WebRequest https://example.com).StatusCode` | Microsoft.PowerShell.Utility; Engine replacement via synchronous XMLHttpRequest; subject to CORS in the browser. Probe requires network access. |
| Join-Path | verified | `Join-Path /work 'a.txt'` | Microsoft.PowerShell.Management |
| Join-String | verified | `1..3 \| Join-String -Separator ','` | Microsoft.PowerShell.Utility |
| Measure-Command | verified | `(Measure-Command { 1 + 1 }).TotalMilliseconds -ge 0` | Microsoft.PowerShell.Utility |
| Measure-Object | verified | `(1..3 \| Measure-Object -Sum).Sum` | Microsoft.PowerShell.Utility |
| Move-Item | verified | `Set-Content /work/mv-src.txt 'move-value'; Move-Item /work/mv-src.txt /work/mv-dst.txt; (Test-Path /work/mv-src.txt).ToString() + (Get-Content /work/mv-dst.txt)` | Microsoft.PowerShell.Management |
| Move-ItemProperty | error | `try { Move-ItemProperty -Path /work -Destination / -Name Name -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Cannot use interface. The IDynamicPropertyCmdletProvider interface is not implemented by this provider. |
| New-Alias | verified | `New-Alias probeNewAlias Get-Date; (Get-Alias probeNewAlias).Definition; Remove-Alias probeNewAlias` | Microsoft.PowerShell.Utility |
| New-Event | error | `$null = Register-EngineEvent -SourceIdentifier ProbeEvent -Action { }; New-Event -SourceIdentifier ProbeEvent \| Out-Null; Start-Sleep -Milliseconds 50; @(Get-Event -SourceIdentifier ProbeEvent -ErrorAction SilentlyContinue).Count -ge 0; Unregister-Event -SourceIdentifier ProbeEvent -ErrorAction SilentlyContinue` | Microsoft.PowerShell.Utility; Event is queued but not delivered (Get-Event finds none); hadErrors is set. — True |
| New-Guid | verified | `(New-Guid).ToString().Length` | Microsoft.PowerShell.Utility |
| New-Item | verified | `(New-Item -ItemType File -Path /work/probe-new.txt -Force).Name` | Microsoft.PowerShell.Management |
| New-ItemProperty | error | `try { New-ItemProperty -Path /work -Name ProbeProp -Value 1 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; FileSystem provider has no arbitrary properties. — caught: Cannot use interface. The IDynamicPropertyCmdletProvider interface is not implemented by this provider. |
| New-Module | verified | `$m = New-Module -ScriptBlock { function Get-ProbeModuleValue { 42 }; Export-ModuleMember -Function Get-ProbeModuleValue }; Import-Module $m; Get-ProbeModuleValue` | Microsoft.PowerShell.Core |
| New-ModuleManifest | verified | `New-ModuleManifest -Path /work/probe-manifest.psd1 -RootModule 'probe.psm1'; Test-Path /work/probe-manifest.psd1` | Microsoft.PowerShell.Core |
| New-Object | verified | `(New-Object System.Version '1.2').Major` | Microsoft.PowerShell.Utility |
| New-PSDrive | verified | `$null = New-PSDrive -Name probe -PSProvider FileSystem -Root /work; Set-Content probe:drive.txt 'drive-value'; Get-Content probe:drive.txt` | Microsoft.PowerShell.Management |
| New-PSRoleCapabilityFile | verified | `New-PSRoleCapabilityFile -Path /work/probe-role.psrc; Test-Path /work/probe-role.psrc` | Microsoft.PowerShell.Core |
| New-PSSession | error | `try { $s = New-PSSession -ErrorAction Stop; 'created'; Remove-PSSession $s } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; Remoting is unavailable. — caught: TypeInitialization_Type, System.Management.Automation.Remoting.Client.WSManClientSessionTransportManager |
| New-PSSessionConfigurationFile | verified | `New-PSSessionConfigurationFile -Path /work/probe-session.pssc; Test-Path /work/probe-session.pssc` | Microsoft.PowerShell.Core |
| New-PSSessionOption | verified | `(New-PSSessionOption).IdleTimeout -is [timespan]` | Microsoft.PowerShell.Core |
| New-PSTransportOption | verified | `(New-PSTransportOption) -ne $null` | Microsoft.PowerShell.Core |
| New-TemporaryFile | verified | `(New-TemporaryFile).Name.Length -gt 0` | Microsoft.PowerShell.Utility |
| New-TimeSpan | verified | `(New-TimeSpan -Minutes 90).TotalHours` | Microsoft.PowerShell.Utility |
| New-Variable | verified | `New-Variable probeNew 5; $probeNew` | Microsoft.PowerShell.Utility |
| oss | verified | `oss \| Out-String` |  |
| Out-Default | verified | `'out-default-value' \| Out-Default; 'done'` | Microsoft.PowerShell.Core |
| Out-File | verified | `'file-value' \| Out-File /work/probe-out.txt; Get-Content /work/probe-out.txt` | Microsoft.PowerShell.Utility |
| Out-GridView | error | `try { 1 \| Out-GridView -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; No GUI. — caught: To use the Out-GridView, install Windows PowerShell ISE by using Server Manager, and then restart this application. () |
| Out-Host | verified | `'out-host-value' \| Out-Host; 'done'` | Microsoft.PowerShell.Core; Runs, but host output is not captured in the execute() result. |
| Out-Null | verified | `1..3 \| Out-Null; 'done'` | Microsoft.PowerShell.Core |
| Out-Printer | error | `try { 'x' \| Out-Printer -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; No printer. — caught: GetDesktopWindow |
| Out-String | verified | `('probe' \| Out-String).Trim()` | Microsoft.PowerShell.Utility |
| Pause | not-supported | `—` | Interactive; waits for Enter. Host has no prompt UI. |
| Pop-Location | verified | `Pop-Location; (Get-Location).Path` | Microsoft.PowerShell.Management |
| prompt | verified | `(prompt).Length -gt 0` |  |
| Protect-CmsMessage | error | `try { Protect-CmsMessage -To 'cn=probe' -Content 'secret' -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Security; No certificate store. — caught: Cannot process argument because the value of argument "applicationBase" is null. Change the value of argument "applicationBase" to a non-null value. |
| Push-Location | verified | `Push-Location /; (Get-Location).Path` | Microsoft.PowerShell.Management |
| Read-Host | not-supported | `—` | Microsoft.PowerShell.Utility; Interactive input; not probed. The host has no prompt UI, so treat as unsupported in practice. |
| Receive-Job | error | `try { Receive-Job -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: The command cannot find a job with the job ID 9999. Verify the value of the Id parameter and then try the command again. |
| Register-ArgumentCompleter | verified | `Register-ArgumentCompleter -CommandName Get-Date -ParameterName Format -ScriptBlock { param($c,$p,$w) 'yyyy' }; 'done'` | Microsoft.PowerShell.Core |
| Register-EngineEvent | verified | `$null = Register-EngineEvent -SourceIdentifier ProbeEngineEvent -Action { }; @(Get-EventSubscriber -SourceIdentifier ProbeEngineEvent).Count; Unregister-Event -SourceIdentifier ProbeEngineEvent` | Microsoft.PowerShell.Utility |
| Register-ObjectEvent | verified | `$timer = New-Object System.Timers.Timer; $null = Register-ObjectEvent -InputObject $timer -EventName Elapsed -SourceIdentifier ProbeObjectEvent; @(Get-EventSubscriber -SourceIdentifier ProbeObjectEvent).Count; Unregister-Event -SourceIdentifier ProbeObjectEvent` | Microsoft.PowerShell.Utility |
| Remove-Alias | verified | `Set-Alias probeRemoveAlias Get-Date; Remove-Alias probeRemoveAlias; Test-Path Alias:probeRemoveAlias` | Microsoft.PowerShell.Utility |
| Remove-Event | error | `$null = Register-EngineEvent -SourceIdentifier ProbeRemoveEvent -Action { }; New-Event -SourceIdentifier ProbeRemoveEvent \| Out-Null; Remove-Event -SourceIdentifier ProbeRemoveEvent -ErrorAction SilentlyContinue; Unregister-Event -SourceIdentifier ProbeRemoveEvent -ErrorAction SilentlyContinue; 'done'` | Microsoft.PowerShell.Utility; Event is queued but not delivered; hadErrors is set. — done |
| Remove-Item | verified | `$null = New-Item -ItemType File -Path /work/probe-remove.txt -Force; Remove-Item /work/probe-remove.txt; Test-Path /work/probe-remove.txt` | Microsoft.PowerShell.Management |
| Remove-ItemProperty | error | `try { Remove-ItemProperty -Path /work -Name ProbeProp -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Cannot use interface. The IDynamicPropertyCmdletProvider interface is not implemented by this provider. |
| Remove-Job | error | `try { Remove-Job -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: The command cannot find a job with the job ID 9999. Verify the value of the Id parameter and then try the command again. |
| Remove-Module | verified | `Set-Content /work/probe-rm.psm1 'function Get-ProbeRmValue { 1 }'; Import-Module /work/probe-rm.psm1; Remove-Module probe-rm; @(Get-Module probe-rm).Count` | Microsoft.PowerShell.Core |
| Remove-PSBreakpoint | verified | `$bp = Set-PSBreakpoint -Variable probeBpRemove -Mode Write; Remove-PSBreakpoint -Id $bp.Id; @(Get-PSBreakpoint -Id $bp.Id -ErrorAction SilentlyContinue).Count` | Microsoft.PowerShell.Utility |
| Remove-PSDrive | verified | `$null = New-PSDrive -Name probe -PSProvider FileSystem -Root /work; Remove-PSDrive probe; @(Get-PSDrive \| Where-Object Name -eq 'probe').Count` | Microsoft.PowerShell.Management |
| Remove-PSSession | error | `try { Remove-PSSession -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: The remote session with the session ID 9999 is not available. |
| Remove-TypeData | verified | `Update-TypeData -TypeName System.String -MemberType NoteProperty -MemberName ProbeNote -Value 'x' -Force; Remove-TypeData -TypeName System.String; 'done'` | Microsoft.PowerShell.Utility |
| Remove-Variable | verified | `$probeRemove = 1; Remove-Variable probeRemove; Test-Path Variable:probeRemove` | Microsoft.PowerShell.Utility |
| Rename-Item | verified | `Set-Content /work/old.txt 'x'; Rename-Item /work/old.txt new.txt; Test-Path /work/new.txt` | Microsoft.PowerShell.Management |
| Rename-ItemProperty | error | `try { Rename-ItemProperty -Path /work -Name Name -NewName ProbeName -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Cannot use interface. The IDynamicPropertyCmdletProvider interface is not implemented by this provider. |
| Resolve-Path | verified | `(Resolve-Path /work).Path` | Microsoft.PowerShell.Management |
| Restart-Computer | error | `try { Restart-Computer -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; No OS to restart. — caught: The term 'shutdown' is not recognized as a name of a cmdlet, function, script file, or executable program. |
| Save-Help | error | `try { Save-Help -DestinationPath /work/help -Force -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; Downloads help content; network-dependent. — caught: Failed to save Help for the module(s) 'Microsoft.PowerShell.Core' with UI culture(s) {en-US} : The path /work/help is not a valid directory. Make sure the directory exists and retry.. |
| Select-Object | verified | `'a','b','c' \| Select-Object -First 2` | Microsoft.PowerShell.Utility |
| Select-String | verified | `'hello world' \| Select-String 'world' \| ForEach-Object { $_.Line }` | Microsoft.PowerShell.Utility; Pipeline input works; -Path fails (provider cannot open files). |
| Select-Xml | verified | `('<root><a>1</a></root>' \| Select-Xml -XPath '/root/a').Node.InnerText` | Microsoft.PowerShell.Utility |
| Send-MailMessage | error | `try { Send-MailMessage -To 'probe@example.com' -From 'probe@example.com' -Subject 'probe' -SmtpServer 'localhost' -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; No SMTP/sockets. — caught: Arg_PlatformNotSupported |
| Set-Alias | verified | `Set-Alias probeAlias2 Get-Date; probeAlias2 -Format yyyy` | Microsoft.PowerShell.Utility |
| Set-AuthenticodeSignature | error | `Set-Content /work/sign.ps1 '1'; try { Set-AuthenticodeSignature -FilePath /work/sign.ps1 -Certificate $null -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Security; No certificate store. — caught: Cannot bind argument to parameter 'Certificate' because it is null. |
| Set-Clipboard | error | `Set-Clipboard 'probe-clip'; Get-Clipboard` | Microsoft.PowerShell.Management; No OS clipboard and the browser Clipboard API is not bridged; set is a no-op and get returns empty. |
| Set-Content | verified | `Set-Content /work/probe-set.txt 'set-value'; Get-Content /work/probe-set.txt` | Microsoft.PowerShell.Management |
| Set-Date | error | `try { Set-Date -Date (Get-Date) -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; Cannot set the system clock. — caught: Operation not permitted |
| Set-ExecutionPolicy | error | `Set-ExecutionPolicy -ExecutionPolicy Bypass -Scope Process -Force; (Get-ExecutionPolicy -Scope Process).ToString()` | Microsoft.PowerShell.Security; Changing execution policy is unavailable. — Unrestricted |
| Set-Item | verified | `$env:PROBE_SET_ITEM = 'before'; Set-Item Env:PROBE_SET_ITEM 'after'; $env:PROBE_SET_ITEM` | Microsoft.PowerShell.Management |
| Set-ItemProperty | verified | `Set-Content /work/prop.txt 'x'; Set-ItemProperty /work/prop.txt -Name IsReadOnly -Value $true; (Get-Item /work/prop.txt).IsReadOnly` | Microsoft.PowerShell.Management |
| Set-Location | verified | `Set-Location /; (Get-Location).Path; Set-Location /work` | Microsoft.PowerShell.Management |
| Set-MarkdownOption | verified | `Set-MarkdownOption -Theme Dark; 'done'` | Microsoft.PowerShell.Utility |
| Set-PSBreakpoint | verified | `$bp = Set-PSBreakpoint -Variable probeBpSet -Mode Write; $bp.Id -ge 0; Remove-PSBreakpoint -Id $bp.Id` | Microsoft.PowerShell.Utility |
| Set-PSDebug | verified | `Set-PSDebug -Off; 'done'` | Microsoft.PowerShell.Core |
| Set-StrictMode | verified | `Set-StrictMode -Version Latest; 'strict'; Set-StrictMode -Off` | Microsoft.PowerShell.Core |
| Set-TraceSource | verified | `Set-TraceSource -Name ProbeTrace -Option None -ErrorAction SilentlyContinue; 'done'` | Microsoft.PowerShell.Utility |
| Set-Variable | verified | `Set-Variable probeVar2 7; $probeVar2` | Microsoft.PowerShell.Utility |
| Show-Command | error | `try { Show-Command Get-Date -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility; No GUI. — caught: To use the Show-Command, install Windows PowerShell ISE by using Server Manager, and then restart this application. () |
| Show-Markdown | verified | `try { Show-Markdown -InputObject '# Title' -ErrorAction Stop \| Out-String } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility |
| Sort-Object | verified | `3,1,2 \| Sort-Object` | Microsoft.PowerShell.Utility |
| Split-Path | verified | `Split-Path /work/a.txt -Leaf` | Microsoft.PowerShell.Management |
| Start-Job | error | `try { $j = Start-Job -ScriptBlock { 1 + 1 } -ErrorAction Stop; $j.State.ToString() } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; Jobs need threads/processes; single-threaded wasm. — caught: The pwsh executable cannot be found at "pwsh". |
| Start-Process | error | `try { Start-Process -FilePath 'echo' -ArgumentList 'hi' -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; No external processes. — caught: Process_PlatformNotSupported |
| Start-Sleep | verified | `Start-Sleep -Milliseconds 1; 'slept'` | Microsoft.PowerShell.Utility; Blocks the executing thread; use the Worker API for long sleeps. |
| Start-Transcript | verified | `Start-Transcript /work/transcript.txt \| Out-Null; 'started'` | Microsoft.PowerShell.Host |
| Stop-Computer | error | `try { Stop-Computer -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; No OS to stop. — caught: The term 'shutdown' is not recognized as a name of a cmdlet, function, script file, or executable program. |
| Stop-Job | error | `try { Stop-Job -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: The command cannot find a job with the job ID 9999. Verify the value of the Id parameter and then try the command again. |
| Stop-Process | error | `try { Stop-Process -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Process_PlatformNotSupported |
| Stop-Transcript | verified | `Start-Transcript /work/transcript.txt \| Out-Null; Stop-Transcript \| Out-Null; Test-Path /work/transcript.txt` | Microsoft.PowerShell.Host |
| Switch-Process | verified | `try { Switch-Process -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core |
| TabExpansion2 | verified | `$r = TabExpansion2 -inputScript 'Get-Chi' -cursorColumn 7; @($r.CompletionMatches).Count -gt 0` |  |
| Tee-Object | verified | `$null = 1..2 \| Tee-Object -Variable probeTee; $probeTee -join ','` | Microsoft.PowerShell.Utility |
| Test-Connection | error | `try { Test-Connection -TargetName 'localhost' -Count 1 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management; No ICMP/sockets. — caught: SystemNetPing_PlatformNotSupported |
| Test-Json | verified | `'{"a":1}' \| Test-Json` | Microsoft.PowerShell.Utility |
| Test-ModuleManifest | verified | `Set-Content /work/probe.psm1 'function Get-ProbeManifestValue { 1 }'; New-ModuleManifest -Path /work/probe-test.psd1 -RootModule 'probe.psm1'; (Test-ModuleManifest /work/probe-test.psd1).Name` | Microsoft.PowerShell.Core |
| Test-Path | verified | `Test-Path /work` | Microsoft.PowerShell.Management |
| Trace-Command | verified | `Trace-Command -Name ParameterBinding -Expression { Get-Date -Format yyyy } -PSHost 2>$null; 'done'` | Microsoft.PowerShell.Utility |
| Unblock-File | error | `Set-Content /work/unblock.txt 'x'; try { Unblock-File /work/unblock.txt -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Utility — caught: getxattr |
| Unprotect-CmsMessage | error | `try { Unprotect-CmsMessage -Content 'not-cms' -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Security — caught: Cannot unprotect message. The input contained no encrypted content. Specify the '-IncludeContext' parameter if you wish to output the original content when no encrypted content is detected. |
| Unregister-Event | error | `$null = Register-EngineEvent -SourceIdentifier ProbeUnregister -Action { }; Unregister-Event -SourceIdentifier ProbeUnregister; @(Get-EventSubscriber -SourceIdentifier ProbeUnregister -ErrorAction SilentlyContinue).Count` | Microsoft.PowerShell.Utility; Subscriber removal works, but hadErrors is set with no error text. — 0 |
| Update-FormatData | verified | `Update-FormatData -ErrorAction SilentlyContinue; 'done'` | Microsoft.PowerShell.Utility |
| Update-Help | error | `try { Update-Help -Force -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core; Downloads help content; network-dependent. — caught: Failed to update Help for the module(s) : |
| Update-List | verified | `$o = [pscustomobject]@{ Items = [System.Collections.ArrayList]@('a') }; $o \| Update-List -Property Items -Add 'b' \| Out-Null; $o.Items -join ','` | Microsoft.PowerShell.Utility |
| Update-TypeData | verified | `Update-TypeData -TypeName System.String -MemberType NoteProperty -MemberName ProbeNote2 -Value 'note-value' -Force; 'x'.ProbeNote2; Remove-TypeData -TypeName System.String` | Microsoft.PowerShell.Utility |
| Wait-Debugger | not-supported | `—` | Microsoft.PowerShell.Utility; Blocks waiting for a debugger; not executed. |
| Wait-Event | error | `$null = Register-EngineEvent -SourceIdentifier ProbeWait -Action { }; New-Event -SourceIdentifier ProbeWait \| Out-Null; $e = Wait-Event -SourceIdentifier ProbeWait -Timeout 2; $null -ne $e; Unregister-Event -SourceIdentifier ProbeWait -ErrorAction SilentlyContinue` | Microsoft.PowerShell.Utility; Event is not delivered to Wait-Event within the timeout (async eventing does not run). — False |
| Wait-Job | error | `try { Wait-Job -Id 9999 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Core — caught: The command cannot find a job with the job ID 9999. Verify the value of the Id parameter and then try the command again. |
| Wait-Process | error | `try { Wait-Process -Id 9999 -Timeout 1 -ErrorAction Stop; 'done' } catch { 'caught: ' + $_.Exception.Message }` | Microsoft.PowerShell.Management — caught: Process_PlatformNotSupported |
| Where-Object | verified | `1..5 \| Where-Object { $_ % 2 -eq 0 }` | Microsoft.PowerShell.Core |
| Write-Debug | verified | `$DebugPreference = 'Continue'; Write-Debug 'debug-value'` | Microsoft.PowerShell.Utility |
| Write-Error | verified | `Write-Error 'error-value' -ErrorAction SilentlyContinue -ErrorVariable probeErr; $probeErr[0].Exception.Message` | Microsoft.PowerShell.Utility; Writes to the error stream, so hadErrors is expected. |
| Write-Host | verified | `Write-Host 'hello-host'` | Microsoft.PowerShell.Utility |
| Write-Information | verified | `Write-Information 'info-value' -InformationAction Continue` | Microsoft.PowerShell.Utility |
| Write-Output | verified | `Write-Output 'hello-output'` | Microsoft.PowerShell.Utility |
| Write-Progress | verified | `Write-Progress -Activity 'probe' -Status 'half' -PercentComplete 50; Write-Progress -Activity 'probe' -Completed; 'done'` | Microsoft.PowerShell.Utility |
| Write-Verbose | verified | `$VerbosePreference = 'Continue'; Write-Verbose 'verbose-value'` | Microsoft.PowerShell.Utility |
| Write-Warning | verified | `Write-Warning 'warn-value' -WarningVariable probeWarn; $probeWarn` | Microsoft.PowerShell.Utility |

## 未登録

以下のコマンドレットは利用できない（`Get-Command` で確認）:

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

PowerShell SDKアセンブリに含まれないモジュール
（CimCmdlets、NetAdapter、ScheduledTasks、PackageManagement等）の
コマンドレットは含まれない。外部プロセス、スレッド／ジョブ、
リモーティング、OS依存操作は、コマンドレットが登録されていても
ブラウザでは利用できない。各コマンドレットを実行すると実際に
何が起きるかは上の表の通り。
