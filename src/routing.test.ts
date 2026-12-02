import { describe, expect, it } from "vitest";
import { bussesOf, outputOf, routeOrder, soloOpen, wouldLoop } from "./routing";
import type { Track } from "./types";

const tr = (
  id: string,
  kind: Track["kind"] = "audio",
  extra: Partial<Track> = {},
): Track => ({
  id,
  name: id,
  kind,
  instrument: "audio-input",
  color: "#fff",
  volume: 0.8,
  pan: 0,
  mute: false,
  solo: false,
  reverb: 0,
  delay: 0,
  cutoff: 1,
  ...extra,
});

describe("busses and returns (issues #16, #17)", () => {
  const gtrL = tr("l", "audio", {
    output: "gtrBus",
    sends: [{ to: "verb", level: 0.3 }],
  });
  const gtrR = tr("r", "audio", { output: "gtrBus" });
  const gtrBus = tr("gtrBus", "bus", { output: "all" });
  const all = tr("all", "bus");
  const verb = tr("verb", "bus", { busFx: "reverb" });
  const p = { tracks: [gtrL, gtrR, gtrBus, all, verb, tr("kick", "drums")] };

  it("follows outputs; a missing or non-bus output is the master", () => {
    expect(outputOf(p, gtrL)).toBe("gtrBus");
    expect(outputOf(p, tr("x", "audio", { output: "kick" }))).toBeNull();
    expect(outputOf(p, tr("x", "audio", { output: "gone" }))).toBeNull();
    expect([...bussesOf(p, gtrL)].sort()).toEqual(["all", "gtrBus", "verb"]);
  });
  it("refuses loops", () => {
    expect(wouldLoop(p, "all", "gtrBus")).toBe(true); // gtrBus already goes to all
    expect(wouldLoop(p, "verb", "all")).toBe(false);
    expect(wouldLoop(p, "gtrBus", "gtrBus")).toBe(true);
  });
  it("a soloed track keeps its busses open; a soloed bus brings in what feeds it", () => {
    expect(
      [
        ...soloOpen({
          tracks: p.tracks.map((t) =>
            t.id === "l" ? { ...t, solo: true } : t,
          ),
        })!,
      ].sort(),
    ).toEqual(["all", "gtrBus", "l", "verb"]);
    expect(
      [
        ...soloOpen({
          tracks: p.tracks.map((t) =>
            t.id === "gtrBus" ? { ...t, solo: true } : t,
          ),
        })!,
      ].sort(),
    ).toEqual(["all", "gtrBus", "l", "r"]);
    expect(soloOpen(p)).toBeNull();
  });
  it("builds busses after what goes into them", () => {
    const order = routeOrder(p).map((t) => t.id);
    expect(order.indexOf("l")).toBeLessThan(order.indexOf("gtrBus"));
    expect(order.indexOf("gtrBus")).toBeLessThan(order.indexOf("all"));
    expect(order.indexOf("l")).toBeLessThan(order.indexOf("verb"));
  });
});
