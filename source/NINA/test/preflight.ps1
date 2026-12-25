param($Case)
$src = Get-Content src/helpers/program/PreFlightCheck.ps1 -Raw
$src = $src.Replace("(Join-Path `$PSScriptRoot 'Common.ps1')", "'./src/helpers/program/Common.ps1'")
function powercfg { $v = if ($Case -eq 'good') { '0x00000000' } else { '0x00000708' }; "  Minimum: 0x00000000"; "  Current AC Power Setting Index: $v"; "  Current DC Power Setting Index: 0x00000384" }
$fake = @'
function Get-PowerSource { [pscustomobject]@{ OnBattery = ('CASE' -eq 'bad'); Percent = 61 } }
function Test-RestartWaiting { 'CASE' -eq 'bad' }
function Get-WaitingUpdates { if ('CASE' -eq 'good') { 0 } else { 2 } }
function Get-ClockError { if ('CASE' -eq 'good') { 0.2 } elseif ('CASE' -eq 'bad') { -95 } else { $null } }
$exit = Invoke-Helper
'@.Replace('CASE', $Case)
$src = $src.Replace('$exit = Invoke-Helper', $fake).Replace('exit $exit', '"exit $exit"')
& ([scriptblock]::Create($src)) -Pictures /tmp/nt/pics -Quiet
