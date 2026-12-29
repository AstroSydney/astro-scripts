"""Builds the N.I.N.A. download: templates, helper scripts and the guide."""
import os, shutil, sys, html
sys.path.insert(0, os.path.dirname(__file__))
import templates
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]; VERSION = "1.0.0"
shutil.rmtree(OUT, ignore_errors=True)
templates.build(os.path.join(OUT, "Sequence templates"))
prog = os.path.join(OUT, "Helper scripts", "program"); os.makedirs(prog)
crlf = lambda t: t.replace("\r\n", "\n").replace("\n", "\r\n")
for f in sorted(os.listdir(HERE + "/helpers/program")):
    text = open(HERE + "/helpers/program/" + f, encoding="ascii").read()
    open(os.path.join(prog, f), "w", encoding="ascii", newline="").write(crlf(text))
HELPERS = [("Pre-flight check", "PreFlightCheck"), ("Night pack-up", "NightPackUp"), ("Morning report", "MorningReport"), ("Hours tracker", "HoursTracker")]
for title, f in HELPERS:
    open(os.path.join(OUT, "Helper scripts", title + ".cmd"), "w", newline="").write(crlf(f"""@echo off
rem {title} {VERSION} by AstroSydney, https://astrosydney.com.au (MIT License)
title {title}
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0program\\{f}.ps1" %*
set result=%errorlevel%
if "%~1"=="" pause
exit /b %result%
"""))
T = [
 ("First night starter", "Easy", "One target, all night. It cools, focuses, centres, guides, takes pictures, then parks and warms up. There is a mono version and a colour version.", "Fill in your target in step 2. The mono version uses a filter called L."),
 ("Dark library builder", "Easy", "Takes 50 bias frames and 20 darks each of 60, 120, 180 and 300 seconds on a cloudy night. Allow about four and a half hours.", "Set the temperature you use for your pictures. The telescope does not move."),
 ("Dawn flats", "Medium", "Takes 20 sky flats for each filter as the sky brightens, and finishes by sunrise. There is a mono version and a colour version.", "Start it after sunset. In the mono version, delete the filters you did not use. It points the telescope high in the west, away from the Sun."),
 ("LRGB night (mono)", "Medium", "Takes L, R, G and B in turn, about an hour a round, and refocuses at each filter change.", "Fill in your target and check the four filters."),
 ("Two-target night", "Medium", "Starts on one target and moves to a second when the first drops below 30 degrees. It handles the meridian flip on both.", "Put the target that sets first in step 2 and the other in step 3. With a mono camera, choose a filter in both steps, because they start out blank."),
 ("Moonlight narrowband (mono)", "Advanced", "Takes Ha while the Moon is up and OIII while it is down. It switches by itself.", "Your filters need to be called Ha and OIII, or choose them again in each step."),
]
H = [
 ("Pre-flight check", "Easy", "Checks disk space, the clock, sleep settings, power and waiting Windows updates before you start.", "It tells you what to fix and where, and changes no settings. To test saving, it makes one tiny file and removes it."),
 ("Night pack-up", "Easy", "Copies the night's pictures to a second drive, sorted by target, filter and date, and checks every copy.", "It never moves, changes or deletes your originals. Run it again and it carries on where it stopped. If the backup folder is new, it makes it."),
 ("Morning report", "Medium", "Makes a one-page summary: hours for each filter, star size through the night, and pictures worth a second look.", "The page opens in your browser and is saved in Documents > AstroSydney reports."),
 ("Hours tracker", "Medium", "Adds up hours for each target and filter over all your nights, and shows what is left to reach your goal.", "Panels of a mosaic count as one target. Type your goals in Hours goals.csv, which it makes next to the report on the first run."),
]
sec = lambda L: "\n".join(f"<h3>{n} <span>{d}</span></h3>\n<p>{a} {b}</p>" for n, d, a, b in L)
page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AstroSydney scripts for N.I.N.A.</title>
<style>body{{font:17px/1.6 Georgia,serif;color:#1c1f26;background:#f6f4ef;margin:0}}main{{max-width:720px;margin:0 auto;padding:40px 20px 64px}}h1{{font-size:32px;line-height:1.2;margin:0 0 8px}}h2{{font-size:23px;margin:40px 0 8px}}h3{{font-size:18px;margin:22px 0 0}}h3 span{{font-weight:normal;color:#8a6414;margin-left:8px}}p{{margin:4px 0 12px}}li{{margin:0 0 8px}}.care{{border:2px solid #a8452a;padding:14px 18px}}code{{font-size:15px;overflow-wrap:anywhere}}</style></head><body><main>
<h1>AstroSydney scripts for N.I.N.A.</h1>
<p>Six sequence templates and four helper scripts, free. Version {VERSION}.</p>
<div class="care"><p><b>Please read this first.</b> The sequence templates move real equipment. Try each one with N.I.N.A.'s simulator camera and mount, then stay with it for one whole night before you leave it alone. If you press Stop, or N.I.N.A. closes, the telescope is not parked for you.</p></div>
<h2>What you need</h2>
<ul><li>Windows 10 or 11, and N.I.N.A. 3.0 or later.</li>
<li>Your location set in N.I.N.A., so it knows when it gets dark.</li>
<li>Plate solving that already works, for centring. If centring fails twice, that target is skipped, so you don't get a night of pictures of the wrong place. A focuser and a guider are helpful. Without them N.I.N.A. marks those steps as failed and carries on.</li>
<li>For the helper scripts, pictures saved as FITS or XISF. N.I.N.A. can start out set to TIFF, so check <b>Options &gt; Imaging</b>.</li></ul>
<h2>Install</h2>
<ol><li>Right-click the ZIP you downloaded, choose <b>Properties</b>, tick <b>Unblock</b> if you see it, and press OK. Then right-click it again and choose <b>Extract All</b>.</li>
<li>Copy the <b>Sequence templates</b> folder into N.I.N.A.'s templates folder. Unless you have changed it, that is <b>Documents &gt; N.I.N.A &gt; Templates</b>.</li>
<li>Keep the <b>Helper scripts</b> folder anywhere you like, with its <b>program</b> folder inside it.</li></ol>
<h2>Use a template</h2>
<ol><li>Open the <b>Sequencer</b> in N.I.N.A. and find the templates list. Restart N.I.N.A. if the new ones are not there.</li>
<li>Drag one into the middle area, where targets go.</li>
<li>Fill in your target, then check the temperature, exposure times and filters. Change anything you like.</li>
<li>Press start. A message asks you to check everything before anything moves.</li></ol>
<p>Filters are matched by name: L, R, G, B, Ha, OIII and SII. If yours are named differently they show up blank, so choose them yourself.</p>
<p>All templates use the gain and offset set in N.I.N.A. The ones that photograph a target cool the camera to minus 10 degrees, wait for darkness, and stop when the target drops below 30 degrees or dawn arrives. Dark library builder also cools to minus 10 degrees, but runs at any time. Dawn flats waits for dawn, stops at sunrise and leaves the camera temperature as it is, so cool the camera first if you want to.</p>
<p>Make sure autofocus works on your telescope first. The night templates refocus after a change of 2 degrees, and if autofocus keeps failing, N.I.N.A. can try again before every picture. If that happens, delete the refocus trigger called <b>AF After Temperature Change</b>.</p>
<h2>The templates</h2>
{sec(T)}
<h2>Use a helper script</h2>
<p>Double-click it. The first time, it asks where your pictures are and remembers the answer.</p>
<p>To choose different folders later, open a Command Prompt in the Helper scripts folder and add <code>-ChangeFolder</code> after the name, for example <code>"Night pack-up.cmd" -ChangeFolder</code>.</p>
<p>To run one at the end of a sequence, add an <b>External Script</b> instruction, choose the script, and type <code>-Quiet</code> after it. Run it once by hand first.</p>
<h2>The helper scripts</h2>
{sec(H)}
<p>Night pack-up and Morning report use the latest night they find. For another night, add its date, for example <code>"Morning report.cmd" -Night 2026-12-24</code>.</p>
<h2>Privacy</h2>
<p>The helper scripts work on your computer and send nothing about you or your pictures. Pre-flight check asks a public time server for the time.</p>
<h2>Licence</h2>
<p>Free to use, share and change under the MIT License. Provided as is, without warranty. You use the templates with your own equipment at your own risk. N.I.N.A. is made by its own team, which is not connected with AstroSydney. Made by AstroSydney, <a href="https://astrosydney.com.au">astrosydney.com.au</a>.</p>
</main></body></html>
"""
open(os.path.join(OUT, "Read me first.html"), "w", encoding="utf-8").write(page)
