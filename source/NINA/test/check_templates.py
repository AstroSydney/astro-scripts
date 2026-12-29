"""Checks every template against the N.I.N.A. source: types, saved properties, ids, parents."""
import re, sys, json, glob, os
SRC, OUT = sys.argv[1:3]
classes = {}
for f in glob.glob(SRC + "/NINA.*/**/*.cs", recursive=True):
    if "NINA.Test" in f: continue
    t = open(f, encoding="utf-8-sig", errors="ignore").read()
    ns = re.search(r"namespace ([\w.]+)", t)
    if not ns: continue
    for m in re.finditer(r"(?:public|internal)\s+(?:abstract |partial |static |sealed )*class (\w+)\s*(?::\s*([\w.]+))?", t):
        end = re.search(r"\n    (?:\[[^\n]*\n    )*public (?:abstract |partial )*class ", t[m.end():])
        body = t[m.end(): m.end() + end.start() if end else None]
        props = {}
        for p in re.finditer(r"\[JsonProperty(?:\((?:propertyName|PropertyName)\s*:?=?\s*(?:nameof\((\w+)\)|\"(\w+)\")\))?\]\s*(?:\[[^\]]*\]\s*)*(?:public|private|protected|internal)\s+(?:virtual |override |new )*([\w<>.?]+)\s+(\w+)", body):
            props[p[1] or p[2] or p[4]] = p[3]
        dll = os.path.relpath(f, SRC).split("/")[0]
        if m[1] in classes and dll == "NINA.Sequencer" and classes[m[1]][1] != dll and not ns[1].endswith("XISF"): del classes[m[1]]
        if m[1] in classes and ns[1] + "." + m[1] == classes[m[1]][0]: classes[m[1]][3].update(props)
        else: classes.setdefault(m[1], [ns[1] + "." + m[1], dll, m[2], props])
def allprops(c):
    out = {}
    while c and c.split(".")[-1] in classes:
        k = classes[c.split(".")[-1]]; out.update(k[3]); c = k[2]
    return out
# the backing-field properties the pattern above can miss
bad = 0
def fail(f, m):
    global bad; bad += 1; print("FAIL", os.path.basename(f), m)
used = set()
for f in sorted(glob.glob(OUT + "/*.template.json")):
    d = json.load(open(f, encoding="utf-8")); ids = {}; n = 0
    def walk(o, owner):
        global n
        if isinstance(o, list): return [walk(x, owner) for x in o]
        if not isinstance(o, dict): return
        if "$ref" in o:
            if o["$ref"] not in ids: fail(f, "ref to unseen id")
            return
        if "$id" in o:
            if o["$id"] in ids: fail(f, "double id")
            ids[o["$id"]] = o
            if ".DateTimeProvider." in o["$type"] and sum(x["$type"] == o["$type"] for x in ids.values() if isinstance(x, dict) and "$type" in x) > 1: fail(f, "a second full copy of " + o["$type"])
        t = o["$type"]
        if t.startswith("System."): return walk(o["$values"], owner)
        full, dll = t.split(", "); short = full.split(".")[-1]; used.add(short)
        c = classes.get(short)
        if not c or c[0] != full or c[1] != dll: return fail(f, "unknown type %s (%s)" % (t, c and c[:2]))
        p = allprops(short)
        for k, v in o.items():
            if k[0] == "$": continue
            if k not in p and k not in ("Name",): fail(f, "%s has no saved property %s" % (short, k))
            if p.get(k) == "int" and type(v) is not int: fail(f, short + "." + k + " should be whole")
            if p.get(k) == "double" and type(v) is not float: fail(f, short + "." + k + " should be decimal")
            if k == "Parent" and (v or {}).get("$ref") != owner: fail(f, short + " wrong parent")
            if k == "TriggerRunner": walk(v, None)
            elif k != "Parent": walk(v, o["$id"] if "Items" in o else owner)
        for k, v in p.items():
            if k not in o and not k.startswith(("User", "Deprecated", "AltitudeOffset")) and k not in ("Comparator","Coordinates","Rotation","Status","ExposureInfoList","ExposureInfoListExpanded"): miss.add((short, k))
    miss = set(); walk(d, None)
    print("ok  " if not bad else "    ", os.path.basename(f), len(ids), "objects; left at default:", sorted(miss))
print("types used:", len(used), sorted(used)); print("problems:", bad); sys.exit(bad > 0)
