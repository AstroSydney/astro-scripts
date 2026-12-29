# Pre-flight check 1.0.0, part of the AstroSydney helper scripts (MIT License)
# Looks for the computer problems that ruin a night. It changes no settings.
# To test saving, it makes one tiny file in the pictures folder and removes it.
param([string]$Pictures, [switch]$ChangeFolder, [switch]$Quiet)
. (Join-Path $PSScriptRoot 'Common.ps1')

$script:Red = 0; $script:Amber = 0
function Good($t) { Write-Host '  OK     ' -ForegroundColor Green -NoNewline; Write-Host $t }
function Look($t, $fix) { $script:Amber++; Write-Host '  LOOK   ' -ForegroundColor Yellow -NoNewline; Write-Host $t; if ($fix) { Write-Host "         $fix" -ForegroundColor DarkGray } }
function Fix($t, $fix) { $script:Red++; Write-Host '  FIX    ' -ForegroundColor Red -NoNewline; Write-Host $t; if ($fix) { Write-Host "         $fix" -ForegroundColor DarkGray } }

function Get-FreeBytes([string]$Folder) {
    # Works for drive letters and for network folders.
    if ($Folder -match '^\\\\') {
        $d = (New-Object -ComObject Scripting.FileSystemObject).GetDrive((New-Object -ComObject Scripting.FileSystemObject).GetDriveName($Folder))
        return [double]$d.AvailableSpace
    }
    return [double](New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($Folder))).AvailableFreeSpace
}

# Asks an internet time server how far out this computer's clock is, in seconds.
function Get-ClockError {
    foreach ($server in 'time.windows.com', 'pool.ntp.org') {
        $udp = $null
        try {
            $udp = New-Object Net.Sockets.UdpClient
            $udp.Client.ReceiveTimeout = 3000
            $udp.Connect($server, 123)
            $ask = New-Object byte[] 48; $ask[0] = 0x1B
            $sent = [datetime]::UtcNow
            [void]$udp.Send($ask, 48)
            $from = New-Object Net.IPEndPoint ([Net.IPAddress]::Any), 0
            $r = $udp.Receive([ref]$from)
            $back = [datetime]::UtcNow
            $sec = [double](([uint32]$r[40] * 16777216.0) + ($r[41] * 65536.0) + ($r[42] * 256.0) + $r[43])
            if ($sec -eq 0) { continue }
            $frac = [double](($r[44] * 16777216.0) + ($r[45] * 65536.0) + ($r[46] * 256.0) + $r[47]) / 4294967296.0
            $true_ = (New-Object datetime 1900, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)).AddSeconds($sec + $frac)
            return ($sent.AddTicks([long](($back - $sent).Ticks / 2)) - $true_).TotalSeconds
        } catch { } finally { if ($udp) { $udp.Close() } }
    }
    return $null
}

# Reads one power setting. Windows prints "plugged in" and "on battery" values as the last two hex numbers.
function Get-PowerValue([string]$Group, [string]$Setting) {
    try { $text = (powercfg /q SCHEME_CURRENT $Group $Setting) -join "`n" } catch { return $null }
    $hex = [regex]::Matches($text, '0x[0-9a-fA-F]{8}')
    if ($hex.Count -lt 2) { return $null }
    [pscustomobject]@{ Mains = [Convert]::ToInt64($hex[$hex.Count - 2].Value, 16); Battery = [Convert]::ToInt64($hex[$hex.Count - 1].Value, 16) }
}

function Get-PowerSource {
    Add-Type -AssemblyName System.Windows.Forms
    $p = [System.Windows.Forms.SystemInformation]::PowerStatus
    [pscustomobject]@{ OnBattery = ($p.PowerLineStatus -eq 'Offline'); Percent = [int](100 * $p.BatteryLifePercent) }
}

function Test-RestartWaiting {
    (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or
    (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending')
}

function Get-WaitingUpdates {
    $s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
    $s.Online = $false   # only what Windows already knows about, so it is quick
    # Old optional drivers can sit in the list for years, so they are left out.
    return [int]$s.Search("IsInstalled=0 and IsHidden=0 and Type='Software' and BrowseOnly=0").Updates.Count
}

function Get-UpdatesPaused {
    $k = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' -ErrorAction SilentlyContinue
    $t = [datetime]::MinValue
    if ($k -and $k.PauseUpdatesExpiryTime -and [datetime]::TryParse($k.PauseUpdatesExpiryTime, [ref]$t)) { return $t }
}

$exit = Invoke-Helper {
    Write-Host ''
    Write-Host "Pre-flight check $AsVersion" -ForegroundColor Cyan
    $folder = Resolve-Folder $Pictures 'Pictures' 'Choose the folder where N.I.N.A. saves your pictures.' (-not $Quiet) $ChangeFolder
    Write-Host "Pictures folder: $folder"
    Write-Host ''

    # 1. Room for tonight's pictures
    try {
        $free = Get-FreeBytes $folder
        $last = Find-FrameFiles $folder | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        $size = 52MB; $basis = 'a 26 megapixel camera'
        if ($last -and $last.Length -gt 1MB) { $size = $last.Length; $basis = 'your last picture' }
        $room = [Math]::Floor($free / $size)
        $text = "$(Format-Size $free) free, enough for about $room pictures (based on $basis)."
        if ($free -lt 5GB -or $room -lt 100) { Fix $text 'Free up some space, or save to another drive.' }
        elseif ($room -lt 400) { Look $text 'That may run out on a long night of short exposures.' }
        else { Good $text }
    } catch { Look 'The free space could not be read.' }

    # 2. Can the folder be written to?
    $probe = Join-Path $folder ('astrosydney-test-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try { [IO.File]::WriteAllText($probe, 'test'); [IO.File]::Delete($probe); Good 'Pictures can be saved to that folder.' }
    catch { Fix 'Nothing can be saved to that folder.' 'Check that the drive is plugged in and not locked.' }

    # 3. Clock
    $off = Get-ClockError
    $zone = [TimeZoneInfo]::Local.DisplayName
    if ($null -eq $off) { Look "The clock could not be checked, because no time server answered. It says $([datetime]::Now.ToString('h:mm:ss tt, d MMMM', $Invariant)), $zone." 'Compare it with your phone.' }
    elseif ([Math]::Abs($off) -gt 30) { Fix ("The clock is out by {0:0} seconds." -f [Math]::Abs($off)) 'Settings > Time & language > Date & time > Sync now. A wrong clock makes the telescope miss.' }
    elseif ([Math]::Abs($off) -gt 2) { Look ("The clock is out by {0:0.0} seconds." -f [Math]::Abs($off)) 'Settings > Time & language > Date & time > Sync now.' }
    else { Good "The clock is right. Time zone: $zone." }

    # 4. Power and sleep
    $power = $null
    try { $power = Get-PowerSource } catch { }
    if ($power -and $power.OnBattery) { Fix "Running on battery, $($power.Percent)% left." 'Plug the computer in.' }
    elseif ($power) { Good 'Plugged in to power.' }
    foreach ($s in @(@('29f6c1db-86da-48c5-9fdb-f2b67b1f44da', 'go to sleep'), @('9d7815a6-7ee4-497e-8888-515a05f02364', 'hibernate'))) {
        $v = Get-PowerValue '238c9fa8-0aad-41ed-83f4-97be242c8f20' $s[0]
        if ($null -eq $v) { if ($s[1] -eq 'go to sleep') { Look 'The sleep setting could not be read.' 'Settings > System > Power: set sleep to Never.' }; continue }
        $now = if ($power -and $power.OnBattery) { $v.Battery } else { $v.Mains }
        if ($now -eq 0) { Good "The computer will not $($s[1]) by itself." }
        else { Fix "The computer will $($s[1]) after $([Math]::Round($now / 60)) minutes without use." 'Settings > System > Power: set sleep to Never.' }
    }
    $usb = Get-PowerValue '2a737441-1930-4402-8d77-b2bebba308a3' '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'
    if ($usb) {
        if ($usb.Mains -eq 0) { Good 'Windows will not switch off USB devices to save power.' }
        else { Look 'Windows may switch off USB devices to save power, which can drop a camera or mount.' 'Control Panel > Power Options > Change advanced power settings > USB settings > USB selective suspend: Disabled.' }
    }

    # 5. Windows updates
    $restart = $false
    try { $restart = Test-RestartWaiting } catch { }
    if ($restart) { Fix 'Windows is waiting to restart to finish an update.' 'Restart now, before you connect anything.' }
    else {
        $paused = $null; $n = $null
        try { $paused = Get-UpdatesPaused } catch { }
        try { $n = Get-WaitingUpdates } catch { }
        if ($paused -and $paused -gt [datetime]::Now) { Good "Windows updates are paused until $($paused.ToString('d MMMM', $Invariant))." }
        elseif ($null -eq $n) { Look 'Windows updates could not be checked.' 'Settings > Windows Update: pause updates before a long night.' }
        elseif ($n -gt 0) { Look "$n Windows update$(if ($n -ne 1) {'s are'} else {' is'}) waiting." 'Settings > Windows Update: install now, or pause updates until after your session.' }
        else { Good 'No Windows updates are waiting.' }
    }

    Write-Host ''
    if ($script:Red) { Write-Host "Not ready yet: $($script:Red) to fix, $($script:Amber) to look at." -ForegroundColor Red; return 1 }
    if ($script:Amber) { Write-Host "Nearly there: $($script:Amber) to look at." -ForegroundColor Yellow; return 0 }
    Write-Host 'All clear. Have a good night.' -ForegroundColor Green
    return 0
}
exit $exit
