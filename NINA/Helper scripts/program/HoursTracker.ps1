# Hours tracker 1.0.0, part of the AstroSydney helper scripts (MIT License)
# Adds up exposure for each target and filter over all your nights. It only reads your pictures.
param([string]$Library, [string]$ReportFolder, [switch]$ChangeFolder, [switch]$Quiet)
. (Join-Path $PSScriptRoot 'Common.ps1')

function Get-Key([string]$Text) { ($Text -replace '[\s_\-]+', '').ToUpperInvariant() }

$exit = Invoke-Helper {
    Write-Host ''
    Write-Host "Hours tracker $AsVersion" -ForegroundColor Cyan
    $folder = Resolve-Folder $Library 'Library' 'Choose the folder that holds the pictures from all your nights.' (-not $Quiet) $ChangeFolder
    if ($ReportFolder) { $ReportFolder = Repair-Path $ReportFolder }
    else {
        $docs = [Environment]::GetFolderPath('MyDocuments'); if (-not $docs) { $docs = [IO.Path]::GetTempPath() }
        $ReportFolder = Join-Path $docs 'AstroSydney reports'
    }
    New-Item -ItemType Directory -Force -Path $ReportFolder | Out-Null

    Write-Host 'Looking through your pictures. A big library takes a few minutes...'
    $files = @(Find-FrameFiles $folder)
    if ($files.Count -eq 0) { throw "There are no FITS or XISF pictures in $folder." }
    $seen = @{}; $lights = New-Object Collections.ArrayList; $bad = 0; $twice = 0; $i = 0
    foreach ($x in $files) {
        $i++
        if (-not $Quiet -and $i % 20 -eq 0) { Write-Progress -Activity 'Reading pictures' -Status "$i of $($files.Count)" -PercentComplete (100 * $i / $files.Count) }
        $f = Get-FrameInfo $x
        if (-not $f) { continue }
        if ($f.Problem) { $bad++; continue }
        if ($f.Type -ne 'LIGHT') { continue }
        # The same picture in two folders counts once.
        $id = Get-FrameId $f
        if ($seen.ContainsKey($id)) { $twice++; continue }
        # Panels of a mosaic add up to one target.
        $f | Add-Member -NotePropertyMembers @{ Panel = $f.Target }
        $f.Target = Get-MosaicName $f.Panel
        $seen[$id] = 1; [void]$lights.Add($f)
    }
    if (-not $Quiet) { Write-Progress -Activity 'Reading pictures' -Completed }
    if ($lights.Count -eq 0) { throw 'No light frames were found in that folder.' }

    # Goals live in a small table that opens in Excel or Notepad.
    $goalFile = Join-Path $ReportFolder 'Hours goals.csv'
    $goals = [ordered]@{}
    if (Test-Path -LiteralPath $goalFile) {
        foreach ($r in (Import-Csv -LiteralPath $goalFile)) {
            if (-not $r.Target) { continue }
            $goals["$(Get-Key $r.Target)|$(Get-Key $r.Filter)"] = [pscustomobject]@{ Target = $r.Target; Filter = $r.Filter; GoalHours = $r.GoalHours }
        }
    }
    $groups = @($lights | Group-Object { "$(Get-Key $_.Target)|$(Get-Key $_.Filter)" })
    $before = $goals.Count
    foreach ($g in $groups) { if (-not $goals.Contains($g.Name)) { $goals[$g.Name] = [pscustomobject]@{ Target = $g.Group[0].Target; Filter = $g.Group[0].Filter; GoalHours = '' } } }
    if ($goals.Count -ne $before) {
        try { $goals.Values | Sort-Object Target, Filter | Export-Csv -LiteralPath $goalFile -NoTypeInformation -Encoding UTF8 }
        catch { Write-Host 'The goals table is open in another program, so new targets were not added to it.' -ForegroundColor Yellow }
    }

    $have = @{}; foreach ($g in $groups) { $have[$g.Name] = $g }
    $e = { param($t) ConvertTo-Html-Text $t }
    $total = ($lights | Measure-Object Seconds -Sum).Sum
    $nights = @($lights | ForEach-Object Night | Sort-Object -Unique).Count
    # Skip rows with no pictures and no goal, such as a target you have renamed.
    $byTarget = @($goals.Keys | Where-Object { $have.ContainsKey($_) -or $goals[$_].GoalHours } | Group-Object { $_.Split('|')[0] })
    $rows = foreach ($t in $byTarget) {
        $s = 0; $nightList = @(); $all = @(); $lines = ''; $missing = 0
        foreach ($k in ($t.Group | Sort-Object)) {
            $g = $have[$k]; $sec = 0
            if ($g) { $sec = ($g.Group | Measure-Object Seconds -Sum).Sum; $nightList += $g.Group | ForEach-Object Night; $all += $g.Group }
            $s += $sec
            $goal = 0.0; $text = [string]$goals[$k].GoalHours -replace ',', '.'
            [void][double]::TryParse($text, 'Float', $Invariant, [ref]$goal)
            $bar = ''; $left = '<span class="soft">no goal set</span>'
            if ($goal -gt 0) {
                $pct = [Math]::Min(100, [Math]::Round(100 * $sec / 3600 / $goal))
                $bar = "<div class=`"track`"><div class=`"fill`" style=`"width:$pct%`"></div></div>"
                $need = $goal * 3600 - $sec
                if ($need -gt 30) { $missing += $need; $left = "$(Format-Hours $need) to go" } else { $left = 'Done' }
            }
            $lines += "<tr><td>$(& $e $goals[$k].Filter)</td><td class=`"n`">$(if ($g) { $g.Count } else { 0 })</td><td class=`"n`">$(Format-Hours $sec)</td><td style=`"width:30%`">$bar</td><td>$left</td></tr>"
        }
        $panels = ''
        $byPanel = @($all | Group-Object { Get-Key $_.Panel })
        if ($byPanel.Count -gt 1) {
            $list = $byPanel | Sort-Object { [regex]::Replace($_.Group[0].Panel, '\d+', { param($m) $m.Value.PadLeft(6, '0') }) } | ForEach-Object { "$(& $e $_.Group[0].Panel): $(Format-Hours ($_.Group | Measure-Object Seconds -Sum).Sum)" }
            $panels = "<p class=`"soft`">Mosaic of $($byPanel.Count) panels. $($list -join ', ').</p>"
        }
        $nn = @($nightList | Sort-Object -Unique).Count
        [pscustomobject]@{ Seconds = $s; Html = "<h2>$(& $e $goals[$t.Group[0]].Target)</h2><p class=`"soft`">$(Format-Hours $s) over $nn night$(if ($nn -ne 1) {'s'})$(if ($missing) { ", $(Format-Hours $missing) still to go" })</p><div class=`"scroll`"><table><tr><th>Filter</th><th class=`"n`">Pictures</th><th class=`"n`">Exposure</th><th>Goal</th><th></th></tr>$lines</table></div>$panels" }
    }
    $html = "<h1>Hours tracker</h1><p class=`"big`">$(Format-Hours $total) of exposure on $($byTarget.Count) target$(if ($byTarget.Count -ne 1) {'s'}) over $nights night$(if ($nights -ne 1) {'s'}).</p>"
    $html += "<p>To set goals, open <b>Hours goals.csv</b> in the same folder as this page, type hours in the GoalHours column, save it and run Hours tracker again.</p>"
    $html += (($rows | Sort-Object Seconds -Descending | ForEach-Object Html) -join '')
    $notes = @()
    if ($twice) { $notes += "$twice duplicate $(if ($twice -eq 1) {'copy was'} else {'copies were'}) counted once." }
    if ($bad) { $notes += "$bad $(if ($bad -eq 1) {'file'} else {'files'}) could not be read." }
    if ($notes) { $html += "<h2>Notes</h2><p>$($notes -join ' ')</p>" }
    $path = Save-Report 'Hours tracker' 'Hours tracker' $html $ReportFolder
    Write-Host "$(Format-Hours $total) on $($byTarget.Count) target$(if ($byTarget.Count -ne 1) {'s'}) over $nights night$(if ($nights -ne 1) {'s'})."
    Write-Host "Saved: $path" -ForegroundColor Green
    if (-not $Quiet) { Start-Process $path }
    return 0
}
exit $exit
