# Morning report 1.0.0, part of the AstroSydney helper scripts (MIT License)
# Writes a one-page summary of a night. It only reads your pictures.
param([string]$Pictures, [string]$Night, [string]$ReportFolder, [switch]$ChangeFolder, [switch]$Quiet)
. (Join-Path $PSScriptRoot 'Common.ps1')

# Star size against time, one colour and shape per filter.
function New-StarChart($Points) {
    $t0 = ($Points | Measure-Object Hour -Minimum).Minimum; $t1 = ($Points | Measure-Object Hour -Maximum).Maximum
    if ($t1 - $t0 -lt 0.5) { $t1 = $t0 + 0.5 }
    $top = [Math]::Max(1, [Math]::Ceiling(($Points | Measure-Object Size -Maximum).Maximum * 1.1))
    $wide = 820; $tall = 300; $padL = 40; $padR = 12; $padT = 14; $padB = 34
    $fx = { param($h) $padL + ($h - $t0) / ($t1 - $t0) * ($wide - $padL - $padR) }
    $fy = { param($s) $tall - $padB - $s / $top * ($tall - $padT - $padB) }
    $n = { param($v) ([double]$v).ToString('0.#', $Invariant) }
    $svg = "<svg viewBox=`"0 0 $wide $tall`" role=`"img`" aria-label=`"Star size through the night`" font-size=`"13`" fill=`"var(--soft)`">"
    $step = [Math]::Max(1, [Math]::Ceiling($top / 5))
    for ($s = 0; $s -le $top; $s += $step) { $y = & $n (& $fy $s); $svg += "<line x1=`"$padL`" x2=`"$($wide - $padR)`" y1=`"$y`" y2=`"$y`" stroke=`"var(--line)`"/><text x=`"$($padL - 8)`" y=`"$y`" dy=`"4`" text-anchor=`"end`">$s</text>" }
    $hs = [Math]::Max(1, [Math]::Ceiling(($t1 - $t0) / 8))
    for ($h = [Math]::Ceiling($t0); $h -le $t1; $h += $hs) { $x = & $n (& $fx $h); $svg += "<text x=`"$x`" y=`"$($tall - 10)`" text-anchor=`"middle`">$(([datetime]::Today.AddHours(12 + $h)).ToString('h tt', $Invariant))</text>" }
    $inks = 'var(--teal)', 'var(--rust)', '#8a63c9', '#b8860b', '#4c8b3f', '#3d74c7', '#b04a86'
    $i = 0; $key = ''
    foreach ($g in ($Points | Group-Object Filter | Sort-Object Name)) {
        $c = $inks[$i % $inks.Count]; $shape = $i % 3; $i++
        foreach ($p in $g.Group) {
            $x = & $fx $p.Hour; $y = & $fy $p.Size
            $tip = "<title>$(ConvertTo-Html-Text $p.Name): $(& $n $p.Size) pixels</title>"
            $svg += switch ($shape) {
                0 { "<circle cx=`"$(& $n $x)`" cy=`"$(& $n $y)`" r=`"4`" fill=`"$c`">$tip</circle>" }
                1 { "<rect x=`"$(& $n ($x - 3.6))`" y=`"$(& $n ($y - 3.6))`" width=`"7.2`" height=`"7.2`" fill=`"$c`">$tip</rect>" }
                2 { "<path d=`"M$(& $n $x) $(& $n ($y - 5))l5 9h-10z`" fill=`"$c`">$tip</path>" }
            }
        }
        $mark = switch ($shape) { 0 { '<circle cx="7" cy="7" r="5"/>' } 1 { '<rect x="2.5" y="2.5" width="9" height="9"/>' } 2 { '<path d="M7 1l6 11H1z"/>' } }
        $key += "<span style=`"display:inline-flex;align-items:center;gap:6px;margin-right:18px`"><svg style=`"width:14px;height:14px;fill:$c`" viewBox=`"0 0 14 14`" aria-hidden=`"true`">$mark</svg>$(ConvertTo-Html-Text $g.Name)</span>"
    }
    return "<p>$key</p><div class=`"scroll`"><div style=`"min-width:560px`">$svg</svg></div></div>"
}

$exit = Invoke-Helper {
    Write-Host ''
    Write-Host "Morning report $AsVersion" -ForegroundColor Cyan
    $folder = Resolve-Folder $Pictures 'Pictures' 'Choose the folder where N.I.N.A. saves your pictures.' (-not $Quiet) $ChangeFolder
    Write-Host 'Reading your pictures...'
    $n = Get-NightFrames $folder $Night
    $day = $n.Night.ToString('d MMMM yyyy', $Invariant)
    $lights = @($n.Frames | Where-Object { $_.Type -eq 'LIGHT' })
    $other = @($n.Frames | Where-Object { $_.Type -ne 'LIGHT' })

    $i = 0; $unmeasured = @()
    foreach ($f in $lights) {
        $i++
        if (-not $Quiet) { Write-Progress -Activity 'Measuring stars' -Status "$i of $($lights.Count)" -PercentComplete (100 * $i / $lights.Count) }
        $m = [AstroSydney.Frame]::Measure($f.File.FullName)
        $f | Add-Member -NotePropertyMembers @{ Size = $m.Size; Stars = $m.Stars; Sky = $m.Background; Why = @() }
        if ($m.Problem) { $unmeasured += $f }
    }
    if (-not $Quiet) { Write-Progress -Activity 'Measuring stars' -Completed }

    # Compare each picture with the others of the same target, filter and exposure.
    foreach ($g in ($lights | Where-Object { $unmeasured -notcontains $_ } | Group-Object Target, Filter, Seconds)) {
        if ($g.Count -lt 5) { continue }
        $size = Get-Median ($g.Group | Where-Object { $_.Size -gt 0 } | ForEach-Object Size)
        $stars = Get-Median ($g.Group | ForEach-Object Stars)
        $sky = Get-Median ($g.Group | ForEach-Object Sky)
        foreach ($f in $g.Group) {
            if ($size -gt 0 -and $f.Size -gt 1.25 * $size -and $f.Size -gt $size + 0.6) { $f.Why += ('Stars are {0:0}% bigger than usual: focus, wind or tracking.' -f (100 * ($f.Size / $size - 1))) }
            if ($stars -ge 10 -and $f.Stars -lt 0.5 * $stars) { $f.Why += "Only $($f.Stars) stars, usually $stars`: cloud or dew." }
            if ($sky -gt 0 -and $f.Sky -gt 1.5 * $sky) { $f.Why += 'Much brighter sky: cloud, moonlight, dawn or a stray light.' }
        }
    }
    foreach ($f in $lights) { if ($null -ne $f.SetTemp -and $null -ne $f.Temp -and [Math]::Abs($f.SetTemp - $f.Temp) -gt 1.5) { $f.Why += ('The camera was at {0:0.0} C instead of {1:0.0} C.' -f $f.Temp, $f.SetTemp) } }
    $look = @($lights | Where-Object { $_.Why.Count })

    $e = { param($t) ConvertTo-Html-Text $t }
    $sum = ($lights | Measure-Object Seconds -Sum).Sum
    $html = "<h1>Morning report</h1><p class=`"soft`">Night of $day</p>"
    if ($lights.Count) {
        $good = $lights.Count - $look.Count
        $html += "<p class=`"big`">$($lights.Count) pictures, $(Format-Hours $sum) of exposure. "
        $html += if ($look.Count) { "$good look fine and $($look.Count) $(if ($look.Count -eq 1) {'is'} else {'are'}) worth a second look.</p>" } else { 'Nothing stands out as a problem.</p>' }
        $html += '<h2>What you captured</h2><div class="scroll"><table><tr><th>Target</th><th>Filter</th><th class="n">Pictures</th><th class="n">Exposure</th><th class="n">Star size</th></tr>'
        foreach ($g in ($lights | Group-Object Target, Filter | Sort-Object Name)) {
            $s = Get-Median ($g.Group | Where-Object { $_.Size -gt 0 } | ForEach-Object Size)
            $html += "<tr><td>$(& $e $g.Group[0].Target)</td><td>$(& $e $g.Group[0].Filter)</td><td class=`"n`">$($g.Count)</td><td class=`"n`">$(Format-Hours ($g.Group | Measure-Object Seconds -Sum).Sum)</td><td class=`"n`">$(if ($s -gt 0) { $s.ToString('0.0', $Invariant) + ' px' } else { 'not measured' })</td></tr>"
        }
        $html += '</table></div>'
        $pts = @($lights | Where-Object { $_.Size -gt 0 } | ForEach-Object { [pscustomobject]@{ Hour = ($_.When - $_.Night.AddHours(12)).TotalHours; Size = $_.Size; Filter = $_.Filter; Name = "$($_.When.ToString('h:mm tt', $Invariant)), $($_.Filter)" } })
        if ($pts.Count -ge 2) { $html += '<h2>Star size through the night</h2><p>Lower is sharper. A slow climb usually means focus drift. Sudden jumps point to wind, cloud or a bump.</p>' + (New-StarChart $pts) }
        $html += '<h2>Worth a second look</h2>'
        if ($look.Count) {
            $html += '<p>Open these before you stack. Nothing has been moved or deleted.</p><div class="scroll"><table><tr><th>Time</th><th>Picture</th><th>Why</th></tr>'
            foreach ($f in $look) { $html += "<tr><td style=`"white-space:nowrap`">$($f.When.ToString('h:mm tt', $Invariant))</td><td>$(& $e $f.File.Name)</td><td>$(& $e ($f.Why -join ' '))</td></tr>" }
            $html += '</table></div>'
        } else { $html += '<p>No picture was clearly worse than the others like it.</p>' }
    } else { $html += '<p class="big">There were no light frames that night.</p>' }
    if ($other.Count) {
        $names = @{ DARK = 'darks'; BIAS = 'bias'; FLAT = 'flats'; FLATDARK = 'flat darks'; SNAPSHOT = 'snapshots' }
        $html += "<h2>Also saved</h2><p>$((($other | Group-Object Type | Sort-Object Name) | ForEach-Object { "$($_.Count) $($names[$_.Name])" }) -join ', ').</p>"
    }
    if ($n.Unreadable.Count) { $html += "<h2>Could not be opened</h2><p>$(($n.Unreadable | ForEach-Object { & $e $_.File.Name }) -join ', ')</p>" }
    $html += '<h2>How it decides</h2><p>Each picture is compared with the others of the same target, filter and exposure, using the middle of the frame. It needs at least five to compare. Star size is the half flux radius, close to the HFR that N.I.N.A. shows but not identical.'
    if ($unmeasured.Count) { $html += " Stars could not be measured in $($unmeasured.Count) $(if ($unmeasured.Count -eq 1) {'picture'} else {'pictures'})." }
    $html += '</p>'
    $path = Save-Report ('Morning report ' + $n.Night.ToString('yyyy-MM-dd', $Invariant)) "Morning report, $day" $html $ReportFolder
    Write-Host "Night of ${day}: $($lights.Count) pictures, $(Format-Hours $sum), $($look.Count) worth a second look."
    Write-Host "Saved: $path" -ForegroundColor Green
    if (-not $Quiet) { Start-Process $path }
    return 0
}
exit $exit
