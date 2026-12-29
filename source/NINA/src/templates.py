"""Writes the AstroSydney sequence templates for N.I.N.A. 3.x."""
import json, os, sys

N = "NINA.Sequencer."
A = ", NINA.Sequencer"
COLL = "System.Collections.ObjectModel.ObservableCollection`1[[%s, NINA.Sequencer]], System.ObjectModel"
CONTINUE, SKIP_SET, ABORT, SKIP_TO_END = 0, 1, 2, 3
LESS_THAN, GREATER_THAN = 1, 3


def node(kind, **props):
    return {"kind": kind, "props": props}


def item(path, name, **props):
    return node("SequenceItem." + path, Name=name, **props)


def container(name, items, conditions=(), triggers=(), kind="Container.SequentialContainer", **props):
    return {"kind": kind, "container": True, "name": name, "items": list(items),
            "conditions": list(conditions), "triggers": list(triggers), "props": props}


def plain(type_name, **props):
    return {"plain": type_name, "props": props}


# ---- building blocks -------------------------------------------------------

def note(text):
    return item("Utility.Annotation", "Annotation", Text=text)


def ask(text):
    return item("Utility.MessageBox", "Message Box", Text=text)


def coords():
    return plain("NINA.Astrometry.InputCoordinates, NINA.Astrometry", RAHours=0, RAMinutes=0, RASeconds=0.0,
                 NegativeDec=False, DecDegrees=0, DecMinutes=0, DecSeconds=0.0)


def loop_data(offset, comparator):
    return plain("NINA.Sequencer.SequenceItem.Utility.WaitLoopData, NINA.Sequencer",
                 Coordinates=coords(), Offset=float(offset), Comparator=comparator)


def provider(name):
    return plain("NINA.Sequencer.Utility.DateTimeProvider.%sProvider, NINA.Sequencer" % name)


def cool():
    return item("Camera.CoolCamera", "Cool Camera", Temperature=-10.0, Duration=10.0)


def warm():
    return item("Camera.WarmCamera", "Warm Camera", Duration=10.0)


def unpark():
    return item("Telescope.UnparkScope", "Unpark Scope")


def track():
    return item("Telescope.SetTracking", "Set Tracking", TrackingMode=0)


def park():
    return item("Telescope.ParkScope", "Park Scope", Attempts=2)


def centre():
    return item("Platesolving.Center", "Slew and center", Inherited=True, Coordinates=coords(),
                Attempts=2, ErrorBehavior=SKIP_SET)


def focus():
    return item("Autofocus.RunAutofocus", "Run Autofocus")


def guide():
    return item("Guider.StartGuiding", "Start Guiding", ForceCalibration=False, Attempts=2)


def stop_guiding():
    return item("Guider.StopGuiding", "Stop Guiding")


def wait_time(when, minutes=0):
    return item("Utility.WaitForTime", "Wait for Time", Hours=0, Minutes=0, MinutesOffset=minutes, Seconds=0,
                SelectedProvider=provider(when))


def wait_altitude(deg):
    return item("Utility.WaitForAltitude", "Wait for Altitude", HasDsoParent=True, AboveOrBelow=">",
                Data=loop_data(deg, GREATER_THAN))


def wait_sun_above(deg):
    # The wait ends once the Sun climbs past this altitude.
    return item("Utility.WaitForSunAltitude", "Wait for Sun Altitude", Data=loop_data(deg, LESS_THAN))


def until(when, minutes=0):
    return node("Conditions.TimeCondition", Hours=0, Minutes=0, MinutesOffset=minutes, Seconds=0,
                SelectedProvider=provider(when))


def times(n):
    return node("Conditions.LoopCondition", CompletedIterations=0, Iterations=n)


def while_above(deg):
    return node("Conditions.AltitudeCondition", HasDsoParent=True, Data=loop_data(deg, LESS_THAN))


def while_moon_up():
    return node("Conditions.MoonAltitudeCondition", Data=loop_data(0, LESS_THAN))


def while_moon_down():
    return node("Conditions.MoonAltitudeCondition", Data=loop_data(0, GREATER_THAN))


def trigger(path, runner=(), **props):
    return node("Trigger." + path, TriggerRunner=container(None, runner), **props)


def dither(every):
    return trigger("Guider.DitherAfterExposures", [item("Guider.Dither", None)], AfterExposures=every)


def flip():
    return trigger("MeridianFlip.MeridianFlipTrigger")


def refocus_filter():
    return trigger("Autofocus.AutofocusAfterFilterChange", [item("Autofocus.RunAutofocus", None)])


def refocus_temp(deg):
    return trigger("Autofocus.AutofocusAfterTemperatureChangeTrigger", [item("Autofocus.RunAutofocus", None)],
                   Amount=float(deg))


def refocus_stars(percent):
    return trigger("Autofocus.AutofocusAfterHFRIncreaseTrigger", [item("Autofocus.RunAutofocus", None)],
                   Amount=float(percent), SampleSize=10)


def filter_info(name):
    # Position -1 makes N.I.N.A. match on the name only. If the name is not in
    # the user's profile the filter is left blank instead of picking a wrong one.
    if name is None:
        return None
    return plain("NINA.Core.Model.Equipment.FilterInfo, NINA.Core", _name=name, _position=-1)


def switch(name, label=None):
    return item("FilterWheel.SwitchFilter", label, Filter=filter_info(name))


def exposure(seconds, kind, label="Take Exposure"):
    return item("Imaging.TakeExposure", label, ExposureTime=float(seconds), Gain=-1, Offset=-1,
                Binning=plain("NINA.Core.Model.Equipment.BinningMode, NINA.Core", X=1, Y=1),
                ImageType=kind, ExposureCount=0)


def shoot(name, count, seconds, every):
    return container("Smart Exposure", [switch(name), exposure(seconds, "LIGHT", None)], [times(count)],
                     [dither(every)], kind="SequenceItem.Imaging.SmartExposure", IsExpanded=True)


def sky_flat(name, count=20):
    frames = container(None, [exposure(0, "FLAT", None)], [times(count)])
    return container("Sky Flat", [item("Utility.Annotation", None, Text=None), item("Utility.Annotation", None, Text=None),
                                  switch(name), item("Utility.Annotation", None, Text=None), frames],
                     kind="SequenceItem.FlatDevice.SkyFlat", IsExpanded=True, MinExposure=0.2, MaxExposure=10.0,
                     HistogramTargetPercentage=0.4, HistogramTolerancePercentage=0.2, ShouldDither=False, Attempts=8)


def set_of(kind, count, seconds):
    label = "%d %s" % (count, "bias" if kind == "BIAS" else "darks of %d s" % seconds)
    return container(label, [exposure(seconds, kind)], [times(count)])


def target(name, items, conditions=(), triggers=()):
    return container(name, items, conditions, triggers, kind="Container.DeepSkyObjectContainer",
                     Target=plain("NINA.Astrometry.InputTarget, NINA.Astrometry", Expanded=True, TargetName="",
                                  PositionAngle=0.0, InputCoordinates=coords()))


def start(*notes):
    return container("1. Get ready", [*notes, cool(), wait_time("NauticalDusk"), unpark(), track()])


def finish(number=3):
    return container("%d. Pack up safely" % number, [stop_guiding(), park(), warm()])


ASK = ("Before you press Continue, check three things: your target is filled in, your filters are right, and the "
       "telescope is free to move. Choose Stop Sequence to stop.")
CARE = [refocus_temp(2), refocus_stars(15), flip()]


def one_target(blocks, extra_conditions=(), triggers=()):
    imaging = container("Take pictures until dawn, or until the target drops below 30 degrees", blocks,
                        [until("Dawn"), while_above(30), *extra_conditions], [*triggers, *CARE])
    return target("2. Your target", [centre(), focus(), guide(), wait_time("Dusk"), imaging, stop_guiding()],
                  [times(1), until("Dawn")])


# ---- the templates ---------------------------------------------------------

TEMPLATES = {
    "First night starter (colour)": lambda: container(None, [
        note("One target, all night, with a colour camera. Fill in step 2. Everything else can stay as it is."),
        ask("Before you press Continue, check two things: your target is filled in, and the telescope is free to move. "
            "Choose Stop Sequence to stop."), start(), one_target([shoot(None, 20, 180, 3)]), finish()]),

    "First night starter (mono)": lambda: container(None, [
        note("One target and one filter, all night, with a mono camera. Fill in step 2 and choose your filter there."),
        ask(ASK), start(), one_target([shoot("L", 20, 120, 3)]), finish()]),

    "LRGB night (mono)": lambda: container(None, [
        note("Takes L, R, G and B in turn, about an hour a round, so clouds never spoil just one colour. "
             "It refocuses at each filter change. If your filters have focus offsets set in N.I.N.A., you can delete that trigger."),
        ask(ASK), start(), one_target([shoot("L", 12, 120, 3), shoot("R", 4, 180, 2), shoot("G", 4, 180, 2),
                                       shoot("B", 4, 180, 2)], triggers=[refocus_filter()]), finish()]),

    "Moonlight narrowband (mono)": lambda: container(None, [
        note("Takes Ha while the Moon is up and OIII while it is down, because moonlight harms OIII far more. "
             "It switches by itself at moonrise and moonset."),
        ask(ASK), start(), one_target([
            container("Moon is down: OIII", [shoot("OIII", 20, 300, 2)], [while_moon_down()]),
            container("Moon is up: Ha", [shoot("Ha", 20, 300, 2)], [while_moon_up()])],
            triggers=[refocus_filter()]), finish()]),

    "Two-target night": lambda: container(None, [
        note("Starts on the first target and moves to the second when the first drops below 30 degrees. "
             "Put the target that sets first in step 2. With a mono camera, choose a filter in BOTH targets, or it uses whichever filter is already in place."),
        ask("Before you press Continue, check that BOTH targets are filled in, a filter is chosen in both if your camera is mono, and the telescope "
            "is free to move. Choose Stop Sequence to stop."),
        start(),
        target("2. First target", [centre(), focus(), guide(), wait_time("Dusk"),
                                   container("Take pictures until it drops below 30 degrees", [shoot(None, 10, 180, 3)],
                                             [until("Dawn"), while_above(30)], CARE),
                                   stop_guiding()], [times(1), until("Dawn")]),
        target("3. Second target", [wait_altitude(30), centre(), focus(), guide(),
                                    container("Take pictures until dawn, or until it drops below 30 degrees",
                                              [shoot(None, 10, 180, 3)], [until("Dawn"), while_above(30)], CARE),
                                    stop_guiding()], [times(1), until("Dawn")]),
        finish(4)]),

    "Dark library builder": lambda: container(None, [
        note("Takes 50 bias frames and 20 darks each of 60, 120, 180 and 300 seconds. Allow about four and a half hours. "
             "The telescope does not move. Set the temperature to the one you use for your pictures."),
        ask("Put the cap on the telescope or camera and keep it somewhere dark. Press Continue when it is covered."),
        cool(),
        item("Utility.WaitForTimeSpan", "Wait for Time Span", Time=300.0),
        set_of("BIAS", 50, 0), set_of("DARK", 20, 60), set_of("DARK", 20, 120), set_of("DARK", 20, 180),
        set_of("DARK", 20, 300), warm()]),
}


def flats(filters, text):
    return lambda: container(None, [
        note(text),
        ask("This points the telescope high in the west at dawn. Check that it is free to move there"
            + (", and delete any filters you did not use tonight" if len(filters) > 1 else "")
            + ". Choose Stop Sequence to stop."),
        wait_time("NauticalDawn"),
        container("Sky flats, finished by sunrise", [
            stop_guiding(), unpark(),
            item("Telescope.SlewScopeToAltAz", "Slew to Alt/Az", Attempts=2, ErrorBehavior=SKIP_SET,
                 Coordinates=plain("NINA.Astrometry.InputTopocentricCoordinates, NINA.Astrometry", AzDegrees=270,
                                   AzMinutes=0, AzSeconds=0.0, AltDegrees=75, AltMinutes=0, AltSeconds=0.0)),
            wait_sun_above(-8), *[sky_flat(f) for f in filters]], [times(1), until("Sunrise")]),
        container("Pack up safely", [park(), warm()])])


TEMPLATES["Dawn flats (mono)"] = flats(
    ["L", "G", "R", "B", "Ha", "OIII", "SII"],
    "Takes 20 sky flats for each filter as the sky brightens, clear filters first and narrowband last. "
    "Keep the camera and focus exactly as they were for your pictures.")
TEMPLATES["Dawn flats (colour)"] = flats(
    [None], "Takes 20 sky flats as the sky brightens. Keep the camera and focus exactly as they were for your pictures.")


# ---- writing the file format -----------------------------------------------

class Writer:
    def __init__(self):
        self.n = 0
        self.shared = {}

    def id(self):
        self.n += 1
        return str(self.n)

    def value(self, v, parent):
        if isinstance(v, dict) and "plain" in v:
            # N.I.N.A. keeps one object per kind of time (dawn, dusk...), so a file may
            # describe each kind in full only once. Later uses must point to the first.
            if ".DateTimeProvider." in v["plain"]:
                if v["plain"] in self.shared:
                    return {"$ref": self.shared[v["plain"]]}
                self.shared[v["plain"]] = str(self.n + 1)
            return {"$id": self.id(), "$type": v["plain"], **{k: self.value(x, parent) for k, x in v["props"].items()}}
        if isinstance(v, dict):
            return self.entity(v, parent)
        return v

    def collection(self, interface, children, owner):
        out = {"$id": self.id(), "$type": COLL % (N + interface)}
        out["$values"] = [self.entity(c, owner) for c in children]
        return out

    def entity(self, e, parent):
        me = self.id()
        out = {"$id": me, "$type": N + e["kind"] + A}
        props = dict(e["props"])
        ref = {"$ref": parent} if parent else None
        if not e.get("container"):
            runner = props.pop("TriggerRunner", None)
            name = props.pop("Name", None)
            out.update({k: self.value(v, me) for k, v in props.items()})
            if e["kind"].startswith("SequenceItem."):
                out["Name"] = name
                out.setdefault("ErrorBehavior", CONTINUE)
                out.setdefault("Attempts", 1)
            out["Parent"] = ref
            if runner:
                out["TriggerRunner"] = self.entity(runner, None)
            return out
        expanded = props.pop("IsExpanded", True)
        out.setdefault("ErrorBehavior", props.pop("ErrorBehavior", CONTINUE))
        out.setdefault("Attempts", props.pop("Attempts", 1))
        out.update({k: self.value(v, me) for k, v in props.items()})
        out["Strategy"] = {"$type": N + "Container.ExecutionStrategy.SequentialStrategy" + A}
        out["Name"] = e["name"]
        out["Conditions"] = self.collection("Conditions.ISequenceCondition", e["conditions"], me)
        out["IsExpanded"] = expanded
        out["Items"] = self.collection("SequenceItem.ISequenceItem", e["items"], me)
        out["Triggers"] = self.collection("Trigger.ISequenceTrigger", e["triggers"], me)
        out["Parent"] = ref
        return out


def build(folder):
    os.makedirs(folder, exist_ok=True)
    for name, make in TEMPLATES.items():
        tree = make()
        tree["name"] = name
        with open(os.path.join(folder, name + ".template.json"), "w", encoding="utf-8", newline="\r\n") as f:
            json.dump(Writer().entity(tree, None), f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    build(sys.argv[1])
