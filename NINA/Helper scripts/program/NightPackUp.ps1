# Night pack-up 1.0.0, part of the AstroSydney helper scripts (MIT License)
# Copies a night's pictures to a second drive, sorts them and checks every copy.
# It never moves, changes or deletes anything.
param([string]$Pictures, [string]$Backup, [string]$Night, [switch]$ChangeFolder, [switch]$Quiet)
. (Join-Path $PSScriptRoot 'Common.ps1')

function Get-Place($f) {
    $day = $f.Night.ToString('yyyy-MM-dd', $Invariant)
    $sec = $f.Seconds.ToString('0.###', $Invariant) + 's'
    $deg = if ($null -ne $f.SetTemp) { $f.SetTemp } else { $f.Temp }
    $deg = if ($null -ne $deg) { ' at ' + [Math]::Round($deg).ToString('0', $Invariant) + 'C' } else { '' }
    $filter = ConvertTo-SafeName $f.Filter
    switch ($f.Type) {
        'DARK'     { return [IO.Path]::Combine('_Calibration', 'Darks', "$sec$deg", $day) }
        'BIAS'     { return [IO.Path]::Combine('_Calibration', "Bias$deg", $day) }
        'FLATDARK' { return [IO.Path]::Combine('_Calibration', 'Flat darks', $sec, $day) }
        'FLAT'     { return [IO.Path]::Combine('_Calibration', 'Flats', $filter, $day) }
        default    { return [IO.Path]::Combine((ConvertTo-SafeName $f.Target), $filter, $day) }
    }
}

function Get-Print([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }

$exit = Invoke-Helper {
    Write-Host ''
    Write-Host "Night pack-up $AsVersion" -ForegroundColor Cyan
    $from = Resolve-Folder $Pictures 'Pictures' 'Choose the folder where N.I.N.A. saves your pictures.' (-not $Quiet) $ChangeFolder
    $to = Resolve-Folder $Backup 'Backup' 'Now choose the backup folder, on a different drive.' (-not $Quiet) $ChangeFolder $true
    $sep = [IO.Path]::DirectorySeparatorChar
    $a = $from.TrimEnd($sep) + $sep; $b = $to.TrimEnd($sep) + $sep
    if ($a.StartsWith($b, 'OrdinalIgnoreCase') -or $b.StartsWith($a, 'OrdinalIgnoreCase')) { throw 'The backup folder and the pictures folder overlap. Run it again with -ChangeFolder and choose a folder on another drive.' }
    if ([IO.Path]::GetPathRoot($from) -eq [IO.Path]::GetPathRoot($to) -and $from -match '^[A-Za-z]:') { Write-Host 'Note: both folders are on the same drive, so this will not protect you if that drive fails.' -ForegroundColor Yellow }

    Write-Host 'Reading your pictures...'
    $n = Get-NightFrames $from $Night
    $day = $n.Night.ToString('d MMMM yyyy', $Invariant)
    $jobs = @($n.Frames)
    foreach ($u in $n.Unreadable) { Write-Host "Could not read $($u.File.Name): $($u.Problem)" -ForegroundColor Yellow }
    if ($jobs.Count -eq 0) { Write-Host "There are no pictures from the night of $day."; return 0 }
    Write-Host "Night of ${day}: $($jobs.Count) pictures, $(Format-Size (($jobs | ForEach-Object { $_.File.Length } | Measure-Object -Sum).Sum))."
    Write-Host "From $from"
    Write-Host "To   $to"
    Write-Host ''

    $copied = 0; $already = 0; $failed = @(); $log = @(); $i = 0
    foreach ($f in $jobs) {
        $i++
        if (-not $Quiet) { Write-Progress -Activity 'Copying and checking' -Status "$i of $($jobs.Count): $($f.File.Name)" -PercentComplete (100 * $i / $jobs.Count) }
        $part = $null; $result = ''; $target = ''
        try {
            $dir = Join-Path $to (Get-Place $f)
            New-Item -ItemType Directory -Force -Path $dir | Out-Null
            $source = Get-Print $f.File.FullName
            $target = Join-Path $dir $f.File.Name; $k = 2; $same = $false
            while (Test-Path -LiteralPath $target) {
                if ((Get-Print $target) -eq $source) { $same = $true; break }
                # A different picture already has this name, so keep both.
                $target = Join-Path $dir ('{0} ({1}){2}' -f $f.File.BaseName, $k, $f.File.Extension); $k++
            }
            if ($same) { $already++; $result = 'already there' }
            else {
                $part = $target + '.part'
                Copy-Item -LiteralPath $f.File.FullName -Destination $part -Force
                if ((Get-Print $part) -ne $source) { throw 'the copy does not match the original' }
                Move-Item -LiteralPath $part -Destination $target
                $part = $null; $copied++; $result = 'copied and checked'
            }
        } catch {
            $why = $_.Exception.GetBaseException().Message
            $failed += "$($f.File.Name): $why"; $result = "failed: $why"
            # Only the unfinished copy made a moment ago is cleared away.
            if ($part -and (Test-Path -LiteralPath $part)) { [IO.File]::Delete($part) }
        }
        $log += [pscustomobject]@{ When = [datetime]::Now.ToString('s'); Original = $f.File.FullName; Copy = $target; Result = $result }
    }
    if (-not $Quiet) { Write-Progress -Activity 'Copying and checking' -Completed }
    $logDir = Join-Path $to '_Pack-up logs'
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $logFile = Join-Path $logDir ($n.Night.ToString('yyyy-MM-dd', $Invariant) + '.csv')
    $log | Export-Csv -LiteralPath $logFile -NoTypeInformation -Append -Encoding UTF8

    $jobs | Where-Object { $_.Type -eq 'LIGHT' } | Group-Object Target | Sort-Object Name | ForEach-Object {
        $parts = $_.Group | Group-Object Filter | Sort-Object Name | ForEach-Object { "$($_.Name) $($_.Count)" }
        Write-Host "  $($_.Name): $($parts -join ', ')"
    }
    Write-Host ''
    Write-Host "$copied copied and checked, $already already there, $($failed.Count) failed."
    if ($failed.Count) {
        $failed | Select-Object -First 10 | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
        Write-Host 'Your originals are safe. Fix the problem and run it again: it carries on where it stopped.' -ForegroundColor Red
        return 1
    }
    if ($n.Unreadable.Count) { Write-Host "$($n.Unreadable.Count) damaged or unreadable $(if ($n.Unreadable.Count -eq 1) {'file was'} else {'files were'}) not copied." -ForegroundColor Yellow; return 1 }
    Write-Host 'Every copy matches its original.' -ForegroundColor Green
    return 0
}
exit $exit
