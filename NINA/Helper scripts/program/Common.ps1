# Shared code for the AstroSydney helper scripts, version 1.0.0
# Copyright (c) 2026 AstroSydney, https://astrosydney.com.au
# Free to use, share and change under the MIT License. Provided as is,
# without warranty of any kind.
# Works with the Windows PowerShell 5.1 that comes with Windows 10 and 11.

$AsVersion = '1.0.0'
$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------------
# Reading picture files. This part is C#, because it is far faster.
# ---------------------------------------------------------------------------
if (-not ('AstroSydney.Frame' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace AstroSydney {
    public class StarResult {
        public int Stars;
        public double Size;        // half flux radius in pixels
        public double Background;  // 0 to 65535
        public string Problem;
    }

    public static class Frame {
        // Returns the header of a FITS or XISF file as name and value pairs.
        public static Dictionary<string, string> ReadHeader(string path) {
            using (FileStream s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
                long start; string xml;
                return Read(s, out start, out xml);
            }
        }

        static byte[] Take(Stream s, int n) {
            byte[] b = new byte[n]; int got = 0;
            while (got < n) {
                int r = s.Read(b, got, n - got);
                if (r <= 0) throw new InvalidDataException("The file ends too early. It may be damaged.");
                got += r;
            }
            return b;
        }

        static Dictionary<string, string> Read(Stream s, out long start, out string xml) {
            Dictionary<string, string> h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            xml = null; start = 0;
            byte[] first = Take(s, 16);
            string magic = Encoding.ASCII.GetString(first, 0, 8);
            if (magic == "XISF0100") {
                int len = BitConverter.ToInt32(first, 8);
                if (len <= 0 || len > 50000000) throw new InvalidDataException("The XISF header is damaged.");
                xml = Encoding.UTF8.GetString(Take(s, len));
                foreach (Match m in Regex.Matches(xml, "<FITSKeyword\\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>")) {
                    string name = Attr(m.Value, "name"), v = Attr(m.Value, "value");
                    if (name != null && !h.ContainsKey(name)) h[name] = Clean(v);
                }
                return h;
            }
            if (!magic.StartsWith("SIMPLE")) throw new InvalidDataException("This is not a FITS or XISF file.");
            s.Position = 0;
            for (int block = 0; block < 400; block++) {
                byte[] b = Take(s, 2880);
                for (int i = 0; i < 2880; i += 80) {
                    string card = Encoding.ASCII.GetString(b, i, 80), key = card.Substring(0, 8).Trim();
                    if (key == "END") { start = s.Position; return h; }
                    if (card[8] != '=' || h.ContainsKey(key)) continue;
                    string v = card.Substring(10);
                    Match q = Regex.Match(v, "^\\s*'((?:[^']|'')*)'");
                    h[key] = q.Success ? q.Groups[1].Value.Replace("''", "'").Trim() : v.Split('/')[0].Trim();
                }
            }
            throw new InvalidDataException("The FITS header has no end. The file may be damaged.");
        }

        static string Attr(string tag, string name) {
            Match m = Regex.Match(tag, "\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')");
            if (!m.Success) return null;
            string v = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
            return v.Replace("&apos;", "'").Replace("&quot;", "\"").Replace("&lt;", "<").Replace("&gt;", ">").Replace("&amp;", "&");
        }

        static string Clean(string v) {
            if (v == null) return "";
            v = v.Trim();
            if (v.Length > 1 && v[0] == '\'' && v[v.Length - 1] == '\'') v = v.Substring(1, v.Length - 2);
            return v.Trim();
        }

        static double Num(Dictionary<string, string> h, string key, double other) {
            string v; double d;
            return h.TryGetValue(key, out v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out d) ? d : other;
        }

        // Measures stars in the middle of the picture, on 2 x 2 blocks so that
        // colour cameras work the same way as mono ones.
        public static StarResult Measure(string path) {
            StarResult r = new StarResult();
            try {
                using (FileStream s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) {
                    long start; string xml;
                    Dictionary<string, string> h = Read(s, out start, out xml);
                    int w, ht, bytes; bool big, isFloat = false; double zero = 0, scale = 1;
                    if (xml == null) {
                        int bp = (int)Num(h, "BITPIX", 0);
                        w = (int)Num(h, "NAXIS1", 0); ht = (int)Num(h, "NAXIS2", 0); big = true;
                        zero = Num(h, "BZERO", 0); scale = Num(h, "BSCALE", 1);
                        if (bp != 16 && bp != -32) { r.Problem = "Stars are measured in 16-bit and 32-bit decimal files only."; return r; }
                        bytes = Math.Abs(bp) / 8; isFloat = bp < 0;
                    } else {
                        Match im = Regex.Match(xml, "<Image\\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>");
                        string geo = Attr(im.Value, "geometry"), fmt = Attr(im.Value, "sampleFormat"), loc = Attr(im.Value, "location");
                        if (Attr(im.Value, "compression") != null) { r.Problem = "Stars can't be measured in compressed XISF files."; return r; }
                        if (geo == null || loc == null || !loc.StartsWith("attachment:") || (fmt != "UInt16" && fmt != "Float32")) { r.Problem = "This kind of XISF file can't be measured."; return r; }
                        string[] g = geo.Split(':');
                        w = int.Parse(g[0]); ht = int.Parse(g[1]); start = long.Parse(loc.Split(':')[1]);
                        big = Attr(im.Value, "byteOrder") == "big"; isFloat = fmt == "Float32"; bytes = isFloat ? 4 : 2;
                    }
                    int cw = Math.Min(w, 3000) & ~1, ch = Math.Min(ht, 3000) & ~1;
                    if (cw < 64 || ch < 64) { r.Problem = "The picture is too small to measure."; return r; }
                    int x0 = ((w - cw) / 2) & ~1, y0 = ((ht - ch) / 2) & ~1, bw = cw / 2, bh = ch / 2;
                    float[] p = new float[bw * bh];
                    double unit = isFloat ? 65535 : 1;
                    byte[] four = new byte[4];
                    for (int y = 0; y < ch; y++) {
                        s.Position = start + ((long)(y0 + y) * w + x0) * bytes;
                        byte[] row = Take(s, cw * bytes);
                        int o = (y / 2) * bw;
                        for (int x = 0; x < cw; x++) {
                            double v; int k = x * bytes;
                            if (!isFloat) {
                                int raw = big ? (row[k] << 8) | row[k + 1] : (row[k + 1] << 8) | row[k];
                                v = xml == null ? (double)(short)raw * scale + zero : raw;
                            } else {
                                if (big) { four[0] = row[k + 3]; four[1] = row[k + 2]; four[2] = row[k + 1]; four[3] = row[k]; v = BitConverter.ToSingle(four, 0); }
                                else v = BitConverter.ToSingle(row, k);
                                v = (v * scale + zero) * unit;
                            }
                            p[o + x / 2] += (float)(v / 4);
                        }
                    }
                    Stars(p, bw, bh, r);
                }
            } catch (Exception e) { r.Problem = e.Message; }
            return r;
        }

        static float Middle(float[] a, int n) { Array.Sort(a, 0, n); return n > 0 ? a[n / 2] : 0; }

        static void Stars(float[] p, int w, int h, StarResult r) {
            const int T = 64;
            int tx = Math.Max(1, w / T), ty = Math.Max(1, h / T);
            float[] bg = new float[tx * ty], nz = new float[tx * ty], buf = new float[T * T];
            for (int j = 0; j < ty; j++) for (int i = 0; i < tx; i++) {
                int n = 0;
                for (int y = j * T; y < (j + 1) * T && y < h; y++) for (int x = i * T; x < (i + 1) * T && x < w; x++) buf[n++] = p[y * w + x];
                float m = Middle(buf, n);
                for (int k = 0; k < n; k++) buf[k] = Math.Abs(buf[k] - m);
                bg[j * tx + i] = m; nz[j * tx + i] = Math.Max(1f, 1.4826f * Middle(buf, n));
            }
            r.Background = Middle((float[])bg.Clone(), bg.Length);
            const int R = 12;
            List<double> sizes = new List<double>(); List<double> flux = new List<double>();
            bool[] seen = new bool[w * h];
            for (int y = R + 1; y < h - R - 1; y++) for (int x = R + 1; x < w - R - 1; x++) {
                int t = Math.Min(ty - 1, y / T) * tx + Math.Min(tx - 1, x / T), q = y * w + x;
                float b = bg[t], v = p[q] - b;
                if (v < 8 * nz[t] || seen[q]) continue;
                bool peak = true; int lit = 0;
                for (int dy = -1; dy <= 1 && peak; dy++) for (int dx = -1; dx <= 1; dx++) {
                    float u = p[q + dy * w + dx];
                    if (u > p[q]) { peak = false; break; }
                    if (u - b > 4 * nz[t]) lit++;
                }
                if (!peak || lit < 4) continue;   // one hot pixel lights up only one block
                double sum = 0, sx = 0, sy = 0, edge = 0; int en = 0;
                for (int dy = -R; dy <= R; dy++) for (int dx = -R; dx <= R; dx++) {
                    int d2 = dx * dx + dy * dy;
                    if (d2 > R * R) continue;
                    seen[q + dy * w + dx] = true;
                    if (d2 > (R - 2) * (R - 2)) { edge += p[q + dy * w + dx]; en++; }
                }
                edge /= en;
                if (edge - b > 0.25 * v || p[q] > 60000) continue;   // crowded, nebula, or too bright
                for (int dy = -R; dy <= R; dy++) for (int dx = -R; dx <= R; dx++) {
                    if (dx * dx + dy * dy > (R - 2) * (R - 2)) continue;
                    double u = Math.Max(0, p[q + dy * w + dx] - edge - nz[t]);
                    sum += u; sx += u * dx; sy += u * dy;
                }
                if (sum <= 0) continue;
                sx /= sum; sy /= sum;
                double hf = 0;
                for (int dy = -R; dy <= R; dy++) for (int dx = -R; dx <= R; dx++) {
                    if (dx * dx + dy * dy > (R - 2) * (R - 2)) continue;
                    double u = Math.Max(0, p[q + dy * w + dx] - edge - nz[t]);
                    hf += u * Math.Sqrt((dx - sx) * (dx - sx) + (dy - sy) * (dy - sy));
                }
                sizes.Add(2 * hf / sum); flux.Add(sum);
            }
            r.Stars = sizes.Count;
            if (sizes.Count < 5) return;
            double[] f = flux.ToArray(), z = sizes.ToArray();
            Array.Sort(f, z);
            int from = Math.Max(0, z.Length - 200), c = z.Length - from;
            double[] top = new double[c]; Array.Copy(z, from, top, 0, c); Array.Sort(top);
            r.Size = top[c / 2];
        }
    }
}
'@
}

# ---------------------------------------------------------------------------
# Settings, folders and small helpers
# ---------------------------------------------------------------------------
$Invariant = [Globalization.CultureInfo]::InvariantCulture

function Get-SettingsPath {
    $root = $env:APPDATA
    if (-not $root) { $root = [IO.Path]::GetTempPath() }
    Join-Path (Join-Path $root 'AstroSydney') 'helper-settings.json'
}

function Get-Setting([string]$Name) {
    $p = Get-SettingsPath
    if (Test-Path -LiteralPath $p) {
        try { return (Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json).$Name } catch { return $null }
    }
}

function Set-Setting([string]$Name, [string]$Value) {
    $p = Get-SettingsPath
    $all = [ordered]@{}
    if (Test-Path -LiteralPath $p) {
        try { (Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $all[$_.Name] = $_.Value } } catch { }
    }
    $all[$Name] = $Value
    New-Item -ItemType Directory -Force -Path (Split-Path $p) | Out-Null
    $all | ConvertTo-Json | Set-Content -LiteralPath $p -Encoding UTF8
}

function Select-Folder([string]$Question) {
    Add-Type -AssemblyName System.Windows.Forms
    $d = New-Object System.Windows.Forms.FolderBrowserDialog
    $d.Description = $Question
    if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { return $d.SelectedPath }
}

# Tidies a typed folder. Windows turns "D:\Pictures\" into D:\Pictures" because of the last backslash.
function Repair-Path([string]$Path) {
    $p = $Path.Trim()
    if ($p.EndsWith('"')) { $p = $p.TrimEnd('"') }
    if ($p.Contains('"')) { throw 'The folder could not be understood. Leave off the last \ before the closing quote mark, for example "D:\My pictures".' }
    if ($p -match '^[A-Za-z]:$') { $p += '\' }
    return $p
}

# Uses the folder given, then the one remembered, then asks.
function Resolve-Folder([string]$Given, [string]$Name, [string]$Question, [bool]$MayAsk, [bool]$AskAgain, [bool]$MayBeNew) {
    if ($Given) {
        $Given = Repair-Path $Given
        if ($MayBeNew -and -not (Test-Path -LiteralPath $Given)) {
            # A new folder is fine as long as its drive is there. It is made when the first picture is copied.
            $full = ''
            try { $full = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Given) } catch { }
            if ($full -and (Test-Path -LiteralPath ([IO.Path]::GetPathRoot($full)))) { return $full }
        }
        if (-not (Test-Path -LiteralPath $Given -PathType Container)) { throw "This folder can't be found: $Given" }
        return (Resolve-Path -LiteralPath $Given).ProviderPath
    }
    $known = Get-Setting $Name
    if ($known -and -not $AskAgain -and (Test-Path -LiteralPath $known -PathType Container)) { return $known }
    if (-not $MayAsk) {
        if ($known) { throw "This folder can't be found: $known. Is the drive plugged in?" }
        throw 'No folder has been chosen yet. Double-click this script once to choose it.'
    }
    if ($known -and -not $AskAgain) { Write-Host "This folder can't be found: $known" -ForegroundColor Yellow }
    Write-Host $Question
    $picked = Select-Folder $Question
    if (-not $picked) { throw 'No folder was chosen, so nothing was done.' }
    Set-Setting $Name $picked
    return $picked
}

function Format-Size([double]$Bytes) {
    if ($Bytes -ge 1TB) { return '{0:0.0} TB' -f ($Bytes / 1TB) }
    if ($Bytes -ge 1GB) { return '{0:0.0} GB' -f ($Bytes / 1GB) }
    return '{0:0} MB' -f ($Bytes / 1MB)
}

function Format-Hours([double]$Seconds) {
    $m = [int][Math]::Round($Seconds / 60)
    if ($m -lt 60) { return "$m min" }
    return '{0} h {1:00} min' -f [Math]::Floor($m / 60), ($m % 60)
}

function Get-Median($Values) {
    $v = @($Values | Sort-Object)
    if ($v.Count -eq 0) { return 0 }
    return $v[[Math]::Floor($v.Count / 2)]
}

# Reads a typed date: 2026-12-24 always works, and so does the way this computer writes dates.
function ConvertTo-Day([string]$Text) {
    $t = [datetime]::MinValue; $none = [Globalization.DateTimeStyles]::None
    if ([datetime]::TryParseExact($Text.Trim(), [string[]]('yyyy-M-d', 'yyyy/M/d', 'yyyyMMdd'), $Invariant, $none, [ref]$t)) { return $t.Date }
    if ([datetime]::TryParse($Text, [Globalization.CultureInfo]::CurrentCulture, $none, [ref]$t)) { return $t.Date }
    throw "The date '$Text' could not be understood. Write it as year-month-day, for example 2026-12-24."
}

# 'M 42 Panel 3' belongs to the mosaic 'M 42'. Other names come back unchanged.
function Get-MosaicName([string]$Target) {
    $n = [regex]::Replace($Target, '[\s_\-,]*\(?(?<![A-Za-z])(panel|pane|tile)[\s_\-#]*\d+([\s_\-x]+\d+)?\)?\s*$', '', 'IgnoreCase')
    if ($n.Trim()) { return $n.Trim() }
    return $Target
}

# The same picture saved in two folders gets the same id.
function Get-FrameId($f) {
    if ($f.Stamp) { return "$($f.Stamp)|$($f.Camera)|$($f.Filter)|$($f.Seconds)" }
    return "$($f.File.Name)|$($f.File.Length)"
}

function ConvertTo-SafeName([string]$Name) {
    $bad = '[<>:"/\\|?*\x00-\x1f]'
    $n = ([regex]::Replace($Name, $bad, '-')).Trim().TrimEnd('.', ' ')
    if (-not $n) { return 'Unnamed' }
    if ($n -match '^(CON|PRN|AUX|NUL|COM\d|LPT\d)$') { return "_$n" }
    return $n
}

function ConvertTo-Html-Text([string]$Text) { [Net.WebUtility]::HtmlEncode($Text) }

# ---------------------------------------------------------------------------
# Frames
# ---------------------------------------------------------------------------
function Find-FrameFiles([string]$Folder) {
    Get-ChildItem -LiteralPath $Folder -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -match '^\.(fits|fit|fts|xisf)$' }
}

# Turns one file into a tidy record, or $null when it is not a raw frame.
function Get-FrameInfo($File) {
    try { $h = [AstroSydney.Frame]::ReadHeader($File.FullName) }
    catch { return [pscustomobject]@{ File = $File; Problem = $_.Exception.GetBaseException().Message } }
    $get = { param($keys) foreach ($k in $keys) { $v = $null; if ($h.TryGetValue($k, [ref]$v) -and $v) { return $v } } }
    $num = { param($keys) $v = & $get $keys; $d = 0.0; if ($v -and [double]::TryParse($v, 'Float', $Invariant, [ref]$d)) { return $d } }

    $typeText = [string](& $get @('IMAGETYP', 'FRAME'))
    if ($typeText -match 'master' -or $File.Name -match '(^|[_\- ])(master|integration|drizzle)') { return $null }
    $type = switch -Regex ($typeText) {
        'dark\s*flat|flat\s*dark' { 'FLATDARK'; break }
        'dark' { 'DARK'; break }
        'bias|zero|offset' { 'BIAS'; break }
        'flat' { 'FLAT'; break }
        'snap' { 'SNAPSHOT'; break }
        default { 'LIGHT' }
    }
    $when = $null
    $styles = [Globalization.DateTimeStyles]
    $t = [datetime]::MinValue
    $local = & $get @('DATE-LOC'); $utc = & $get @('DATE-OBS')
    if ($local -and [datetime]::TryParse($local, $Invariant, $styles::None, [ref]$t)) { $when = $t }
    elseif ($utc -and [datetime]::TryParse($utc, $Invariant, ($styles::AssumeUniversal -bor $styles::AdjustToUniversal), [ref]$t)) { $when = $t.ToLocalTime() }
    else { $when = $File.LastWriteTime }

    $filter = & $get @('FILTER'); if (-not $filter) { $filter = 'No filter' }
    $target = & $get @('OBJECT'); if (-not $target) { $target = 'No target name' }
    $set = & $num @('SET-TEMP'); $temp = & $num @('CCD-TEMP')
    [pscustomobject]@{
        File = $File; Problem = $null; Type = $type; When = $when; Night = $when.AddHours(-12).Date
        Target = $target; Filter = $filter; Seconds = [double](& $num @('EXPTIME', 'EXPOSURE'))
        SetTemp = $set; Temp = $temp; Camera = [string](& $get @('INSTRUME'))
        Stamp = [string](& $get @('DATE-OBS', 'DATE-LOC'))
    }
}

# Frames from one night, which runs from midday to midday. Without a date, the latest night is used.
function Get-NightFrames([string]$Folder, $Night) {
    $files = @(Find-FrameFiles $Folder)
    if ($files.Count -eq 0) { throw "There are no FITS or XISF pictures in $Folder. If N.I.N.A. saves yours as TIFF, change Options > Imaging > File Settings to FITS or XISF." }
    if ($Night) { $day = ConvertTo-Day $Night; $near = $files }
    else {
        $newest = ($files | Measure-Object LastWriteTime -Maximum).Maximum
        $near = @($files | Where-Object { $_.LastWriteTime -gt $newest.AddDays(-2) })
    }
    $frames = @($near | ForEach-Object { Get-FrameInfo $_ } | Where-Object { $_ })
    $bad = @($frames | Where-Object Problem)
    $good = @($frames | Where-Object { -not $_.Problem })
    if (-not $Night) {
        if ($good.Count -eq 0) { throw "None of the newest pictures in $Folder could be read." }
        $day = ($good | Measure-Object Night -Maximum).Maximum
    }
    [pscustomobject]@{ Night = $day; Frames = @($good | Where-Object { $_.Night -eq $day } | Sort-Object When); Unreadable = $bad }
}

# ---------------------------------------------------------------------------
# Web page reports
# ---------------------------------------------------------------------------
$AsStyle = @'
:root{--bg:#f7f3ec;--ink:#22201d;--soft:#6a635a;--line:#ddd3c4;--rust:#a8452a;--teal:#1f6f73;--card:#fffdf9}
@media(prefers-color-scheme:dark){:root{--bg:#171412;--ink:#f1ebe2;--soft:#b3a99b;--line:#3b342d;--rust:#e58a66;--teal:#6cc0c2;--card:#211c19}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Segoe UI",system-ui,sans-serif}
main{max-width:860px;margin:0 auto;padding:36px 20px 60px}h1{font-size:30px;line-height:1.2;margin:0 0 4px}h2{font-size:20px;margin:36px 0 10px}
p{margin:0 0 12px}.soft{color:var(--soft)}.big{font-size:20px}table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:8px 14px 8px 0;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600;color:var(--soft)}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}.scroll{overflow-x:auto}svg{display:block;width:100%;height:auto}
.track{background:var(--line);height:10px;min-width:120px}.fill{background:var(--teal);height:10px}td{overflow-wrap:anywhere}footer{margin-top:44px;color:var(--soft);font-size:14px}a{color:var(--teal)}
'@

function Save-Report([string]$Name, [string]$Title, [string]$Body, [string]$OutFolder) {
    if ($OutFolder) { $OutFolder = Repair-Path $OutFolder }
    else {
        $docs = [Environment]::GetFolderPath('MyDocuments')
        if (-not $docs) { $docs = [IO.Path]::GetTempPath() }
        $OutFolder = Join-Path $docs 'AstroSydney reports'
    }
    New-Item -ItemType Directory -Force -Path $OutFolder | Out-Null
    $path = Join-Path $OutFolder ($Name + '.html')
    $page = "<!DOCTYPE html><html lang=`"en`"><head><meta charset=`"utf-8`"><meta name=`"viewport`" content=`"width=device-width,initial-scale=1`"><title>$(ConvertTo-Html-Text $Title)</title><style>$AsStyle</style></head><body><main>$Body<footer>Made on $([datetime]::Now.ToString('d MMMM yyyy, h:mm tt', $Invariant)) by AstroSydney helper scripts $AsVersion. <a href=`"https://astrosydney.com.au`">astrosydney.com.au</a></footer></main></body></html>"
    [IO.File]::WriteAllText($path, $page, (New-Object Text.UTF8Encoding $false))
    return $path
}

# Runs a script, shows any failure in plain words and returns an exit code.
function Invoke-Helper([scriptblock]$Work) {
    try { $code = & $Work | Select-Object -Last 1; if ($null -eq $code) { $code = 0 }; return [int]$code }
    catch {
        Write-Host ''
        Write-Host 'It could not finish.' -ForegroundColor Red
        Write-Host $_.Exception.GetBaseException().Message -ForegroundColor Red
        return 1
    }
}
