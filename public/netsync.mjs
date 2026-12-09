// Smooth online play for guests (non-host players).
//  · other karts / hazards: snapshot interpolation (rendered ~100 ms in the past → no stutter, even with packet loss)
//  · my own kart: client-side prediction (runs the same physics locally with my inputs → instant response),
//    then gently corrected toward the host's authoritative state (snaps only on big differences, e.g. respawn).
import { makeTrack, step, angleDiff } from "./core.mjs?v=0.10.0";

const DELAY = 0.1; // seconds of interpolation buffer
const TIMERS = ["boost", "shield", "stun", "spin", "trap", "shrink", "ink", "magnet", "inv"];
const lerp = (a, b, t) => a + (b - a) * t;
const lerpAngle = (a, b, t) => a + angleDiff(b, a) * t;

export class NetSync {
  /**
   * @param first  first full snapshot
   * @param myId   my racer id
   * @param opts   { rtt: () => seconds, now: () => ms, events: shared events array (P2P) }
   */
  constructor(first, myId, opts = {}) {
    this.myId = myId;
    this.now = opts.now || (() => performance.now());
    this.rtt = opts.rtt || (() => 0.1);
    this.eventsRef = opts.events || null;
    this.track = makeTrack(first.map);
    this.buf = [];
    this.offs = [];
    this.pred = null;
    this.acc = 0;
    this.push(first);
  }
  push(snap) {
    const now = this.now();
    if (this.latest && snap.time <= this.latest.time) return; // late / duplicate packet
    this.offs.push(now - snap.time * 1000);
    if (this.offs.length > 60) this.offs.shift();
    this.offset = Math.min(...this.offs); // fastest delivery ≈ true clock offset
    this.buf.push(snap);
    if (this.buf.length > 40) this.buf.shift();
    this.latest = snap;
    this.latestAt = now;
  }
  interpolated() {
    const t = (this.now() - this.offset) / 1000 - DELAY;
    const buf = this.buf;
    if (buf.length === 1 || t <= buf[0].time) return buf[0];
    for (let i = buf.length - 1; i > 0; i--) {
      const a = buf[i - 1],
        b = buf[i];
      if (t >= a.time) {
        if (t >= b.time) return ahead(b, Math.min(0.25, t - b.time)); // packets late/lost → short extrapolation
        return blend(a, b, (t - a.time) / (b.time - a.time), this.track.length);
      }
    }
    return buf.at(-1);
  }
  /** call every frame; returns the snapshot to render */
  frame(input, dt) {
    const L = this.latest;
    const base = this.interpolated();
    const out = { ...base, events: this.eventsRef || L.events || [], phase: L.phase, winner: L.winner, finishDeadline: L.finishDeadline };
    const H = L.racers.find((r) => r.id === this.myId);
    if (!H) return out;
    const usePrediction = L.phase === "racing" && L.time > 0 && H.finish === null && H.fall <= 0 && !H.ai;
    if (!usePrediction) {
      this.pred = null;
      out.racers = base.racers.map((r) => (r.id === this.myId ? H : r));
      return out;
    }
    const age = (this.now() - this.latestAt) / 1000;
    const lag = Math.min(0.6, age + this.rtt()); // host state lags my inputs by ≈ RTT + packet age
    if (!this.pred) this.pred = extrapolated(H, lag);
    const p = this.pred;
    // authoritative fields from the host
    for (const k of TIMERS) p[k] = Math.max(p[k] || 0, H[k] || 0);
    Object.assign(p, { items: H.items, rank: H.rank, charge: H.charge, magnetTarget: H.magnetTarget, finish: null, ai: false });
    if (!p.boost) p.boostKind = "";
    else if (H.boostKind) p.boostKind = H.boostKind;
    // local physics with my own inputs
    p.input = { gas: +input.gas || 0, brake: +input.brake || 0, steer: +input.steer || 0, drift: !!input.drift, use: 0, use2: 0, swap: 0, reset: 0 };
    p.last = { use: 0, use2: 0, swap: 0, reset: 0 };
    const mini = { track: this.track, racers: [p], boxes: [], hazards: [], events: [], time: Math.max(0.01, L.time), laps: L.laps, phase: "racing", winner: null, finishDeadline: null, random: () => 0.5, seq: 0 };
    this.acc += dt;
    while (this.acc >= 1 / 60) {
      step(mini, 1 / 60);
      mini.phase = "racing";
      p.finish = null;
      this.acc -= 1 / 60;
    }
    if (!Number.isFinite(p.x + p.z + p.y + p.speed)) Object.assign(p, extrapolated(H, lag));
    // reconcile toward the host (extrapolated to "now")
    const target = extrapolated(H, lag);
    const ex = target.x - p.x,
      ez = target.z - p.z,
      err = Math.hypot(ex, ez);
    if (err > 7 || Math.abs(target.y - p.y) > 6) {
      this.pred = Object.assign(target, { input: p.input, last: p.last });
    } else {
      const k = Math.min(1, dt * (err > 2.5 ? 6 : 2.5));
      p.x += ex * k;
      p.z += ez * k;
      p.speed += (H.speed - p.speed) * Math.min(1, dt * 1.5);
      p.progress += (target.progress - p.progress) * Math.min(1, dt * 2);
      if (Math.abs(angleDiff(target.heading, p.heading)) > 1.2) p.heading = p.yaw = target.heading;
    }
    const me = { ...H, ...this.pred, id: H.id, name: H.name, color: H.color, items: H.items, rank: H.rank, finish: H.finish, lap: H.lap };
    delete me.input;
    delete me.last;
    out.racers = base.racers.map((r) => (r.id === this.myId ? me : r));
    return out;
  }
}

function extrapolated(H, dt) {
  const r = JSON.parse(JSON.stringify(H));
  if (!r.air && r.trap <= 0 && r.stun <= 0) {
    r.x += Math.sin(r.heading) * r.speed * dt;
    r.z += Math.cos(r.heading) * r.speed * dt;
    r.progress += r.speed * dt;
  }
  return r;
}

function ahead(b, dt) {
  if (dt <= 0) return b;
  return {
    ...b,
    racers: b.racers.map((r) =>
      r.air || r.trap > 0 || r.stun > 0 || r.fall > 0 ? r : { ...r, x: r.x + Math.sin(r.heading) * r.speed * dt, z: r.z + Math.cos(r.heading) * r.speed * dt, progress: r.progress + r.speed * dt },
    ),
  };
}

function blend(a, b, t, trackLen) {
  const racers = b.racers.map((rb, i) => {
    const ra = a.racers[i];
    if (!ra || ra.id !== rb.id || Math.hypot(rb.x - ra.x, rb.z - ra.z) > 12) return rb; // teleport (respawn) → no smear
    return {
      ...rb,
      x: lerp(ra.x, rb.x, t),
      z: lerp(ra.z, rb.z, t),
      y: lerp(ra.y, rb.y, t),
      yaw: lerpAngle(ra.yaw, rb.yaw, t),
      heading: lerpAngle(ra.heading, rb.heading, t),
      speed: lerp(ra.speed, rb.speed, t),
      progress: lerp(ra.progress, rb.progress, t),
      s: Math.abs(rb.s - ra.s) > trackLen / 2 ? rb.s : lerp(ra.s, rb.s, t),
    };
  });
  const prevH = new Map(a.hazards.map((h) => [h.id, h]));
  const hazards = b.hazards.map((hb) => {
    const ha = prevH.get(hb.id);
    if (!ha || hb.x === undefined) return hb;
    return { ...hb, x: lerp(ha.x, hb.x, t), y: lerp(ha.y, hb.y, t), z: lerp(ha.z, hb.z, t), age: lerp(ha.age, hb.age, t) };
  });
  return { ...b, time: lerp(a.time, b.time, t), racers, hazards };
}
