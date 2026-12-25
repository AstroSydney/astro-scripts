"""Made-up raw frames with known answers, written the way N.I.N.A. writes them."""
import numpy as np, os, sys, datetime as dt
OUT = sys.argv[1]; rng = np.random.default_rng(4)
W, H = 1600, 1200
base_xy = rng.uniform([40, 40], [W-40, H-40], (140, 2)); base_f = 10 ** rng.uniform(3.6, 5.4, 140)
def picture(fwhm, stars=140, sky=900, seed=0, bayer=False):
    r = np.random.default_rng(seed); im = np.full((H, W), float(sky)); s = fwhm / 2.355
    for (x, y), f in zip(base_xy[:stars] + r.uniform(-3, 3, 2), base_f[:stars]):
        X, Y = int(x), int(y); k = 20
        yy, xx = np.mgrid[max(0,Y-k):min(H,Y+k+1), max(0,X-k):min(W,X+k+1)]
        im[yy, xx] += f / (2*np.pi*s*s) * np.exp(-((xx-x)**2+(yy-y)**2)/(2*s*s))
    if bayer: im[::2, ::2] *= .6; im[1::2, 1::2] *= .5
    im = r.poisson(im) + r.normal(0, 8, im.shape)
    hot = r.integers(0, W*H, 300); im.flat[hot] = 30000
    return np.clip(im, 0, 65535).astype(np.uint16)
def cards(d):
    c = []
    for k, v in d.items():
        v = "'%-8s'" % v.replace("'", "''") if isinstance(v, str) else ("T" if v is True else repr(v)).rjust(20)
        c.append(("%-8s= %s / note" % (k, v)).ljust(80)[:80])
    c.append("END".ljust(80)); s = "".join(c); return s.ljust(-(-len(s)//2880)*2880).encode()
def meta(kind, when, exp, target=None, filt=None, temp=-10.1):
    utc = when - dt.timedelta(hours=10)
    d = {"IMAGETYP": kind, "EXPOSURE": exp, "EXPTIME": exp, "DATE-LOC": when.isoformat(timespec="milliseconds"), "DATE-OBS": utc.isoformat(timespec="milliseconds"), "INSTRUME": "Test Cam", "SET-TEMP": -10.0, "CCD-TEMP": temp}
    if filt: d["FILTER"] = filt
    if target: d["OBJECT"] = target
    return d
def save(path, im, m, when):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if path.endswith(".xisf"):
        kw = "".join('<FITSKeyword name="%s" value="%s" comment="x"/>' % (k, ("'%s'" % v.replace("&", "&amp;").replace("'", "&apos;").replace("<", "&lt;")) if isinstance(v, str) else v) for k, v in m.items())
        x = lambda p: ('<?xml version="1.0"?><xisf version="1.0"><Image geometry="%d:%d:1" sampleFormat="UInt16" colorSpace="Gray" location="attachment:%d:%d">%s</Image></xisf>' % (W, H, p, W*H*2, kw)).encode()
        p = 8192; b = x(p); data = b"XISF0100" + len(b).to_bytes(4, "little") + b"\0"*4 + b
        data = data.ljust(p, b"\0") + im.astype("<u2").tobytes()
    else:
        h = {"SIMPLE": True, "BITPIX": 16, "NAXIS": 2, "NAXIS1": W, "NAXIS2": H, "BZERO": 32768, **m}
        b = (im.astype(np.int32) - 32768).astype(">i2").tobytes(); data = cards(h) + b.ljust(-(-len(b)//2880)*2880, b"\0")
    open(path, "wb").write(data); t = when.timestamp(); os.utime(path, (t, t))
def night(day, plan):
    t = dt.datetime.fromisoformat(day + "T20:30:00"); n = 0
    for kind, target, filt, exp, count, ext, odd in plan:
        for i in range(count):
            n += 1; o = odd.get(i, {})
            fw = o.get("fwhm", 4 + .02*i)
            im = picture(fw, o.get("stars", 140), o.get("sky", 900), n, o.get("bayer", False)) if kind == "LIGHT" else np.full((H, W), 500 + n, np.uint16)
            tn = target or "Cal"
            name = "%s_%s_%ss_%04d.%s" % (t.strftime("%Y-%m-%d_%H-%M-%S"), filt or "", exp, n, ext)
            save("%s/%s/%s/%s" % (OUT, day, kind, name), im, meta(kind, t, float(exp), target, filt, o.get("temp", -10.1)), t)
            t += dt.timedelta(seconds=exp + 20)
night("2026-12-20", [("LIGHT", "NGC 300", "L", 120, 6, "fits", {}), ("LIGHT", "NGC 300", "Ha", 300, 3, "fits", {})])
night("2026-12-24", [("LIGHT", "ngc300", "L", 180, 14, "fits", {6: {"fwhm": 7.5}, 9: {"stars": 20}, 12: {"sky": 3000}}),
    ("LIGHT", "Barnard's <Loop>/S 276", "Ha", 300, 12, "xisf", {3: {"temp": -6.0}}),
    ("LIGHT", "Orion", None, 60, 5, "fits", {i: {"bayer": True} for i in range(5)}),
    ("DARK", None, None, 300, 2, "fits", {}), ("FLAT", None, "L", 2, 3, "fits", {}), ("BIAS", None, None, 0, 2, "fits", {})])
open(OUT + "/2026-12-24/LIGHT/broken.fits", "wb").write(b"SIMPLE  =                    T".ljust(500)); 
t = dt.datetime(2026, 12, 25, 3).timestamp(); os.utime(OUT + "/2026-12-24/LIGHT/broken.fits", (t, t))
