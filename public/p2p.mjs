import { safeKart } from "./karts.mjs?v=0.14.0";
// TURBO KART — serverless online play.
// The host's browser runs the race (same code as solo) and talks to every guest over WebRTC DataChannels.
// Firebase Realtime Database is only used as a tiny "signaling" mailbox (room code, offer/answer),
// through its REST API — no Firebase SDK needed.
//
//  rooms/{CODE}/info            { map, laps, count, difficulty, host, state: "lobby"|"racing"|"results", n, created, alive }
//
// v0.11 owner-authoritative karts: each guest simulates its own kart and sends its state ("st", ~30 Hz);
// the host keeps the world (items, hazards, AI, laps, ranking) and sends back effects ("fx").
// The room survives the end of a race so the same group can play again ("한 판 더").
//  rooms/{CODE}/joins/{gid}     { name, t }                       ← guest knocks
//  rooms/{CODE}/signal/{gid}    { offer, answer, reject }         ← SDP exchange (non-trickle ICE)

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const makeCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
const makeId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const SEND_HZ = 20;
const STATE_HZ = 30; // guest → host: own kart state
const ALIVE_MS = 45000; // a room whose host stopped sending heartbeats for this long is dead
export const validCode = (c) => /^[A-Z0-9]{2,10}$/.test(c);

// ------------------------------------------------------------ Realtime Database (REST + SSE streaming)
export class RTDB {
  constructor(url) {
    this.url = String(url || "").replace(/\/+$/, "");
  }
  u(path) {
    return `${this.url}/${path}.json`;
  }
  async req(method, path, body, keepalive = false) {
    const r = await fetch(this.u(path), {
      method,
      keepalive,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw Error(`Firebase ${method} ${r.status}`);
    return r.json();
  }
  get(path) {
    return this.req("GET", path);
  }
  put(path, v) {
    return this.req("PUT", path, v);
  }
  patch(path, v) {
    return this.req("PATCH", path, v);
  }
  del(path, keepalive = false) {
    return this.req("DELETE", path, undefined, keepalive).catch(() => null);
  }
  /** keeps a local mirror of `path` and calls cb(mirror) on every change. returns close() */
  listen(path, cb) {
    let data = null;
    const set = (p, d) => {
      const keys = p.split("/").filter(Boolean);
      if (!keys.length) {
        data = d;
        return;
      }
      if (data === null || typeof data !== "object") data = {};
      let o = data;
      for (let i = 0; i < keys.length - 1; i++) {
        if (o[keys[i]] === null || typeof o[keys[i]] !== "object") o[keys[i]] = {};
        o = o[keys[i]];
      }
      const last = keys.at(-1);
      if (d === null) delete o[last];
      else o[last] = d;
    };
    const es = new EventSource(this.u(path));
    es.addEventListener("put", (e) => {
      const m = JSON.parse(e.data);
      set(m.path, m.data);
      cb(data);
    });
    es.addEventListener("patch", (e) => {
      const m = JSON.parse(e.data);
      for (const [k, v] of Object.entries(m.data || {})) set(`${m.path}/${k}`, v);
      cb(data);
    });
    es.addEventListener("cancel", () => es.close());
    return () => es.close();
  }
}

function iceDone(pc, ms = 3500) {
  return new Promise((res) => {
    if (pc.iceGatheringState === "complete") return res();
    const t = setTimeout(res, ms);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        res();
      }
    });
  });
}
const send = (ch, msg) => {
  if (ch && ch.readyState === "open") ch.send(typeof msg === "string" ? msg : JSON.stringify(msg));
};

// ------------------------------------------------------------ compact snapshot (≈1 KB)
const NUM = ["x", "z", "y", "vy", "yaw", "heading", "s", "progress", "speed", "boost", "shield", "stun", "spin", "trap", "shrink", "ink", "magnet", "charge", "instant", "fall", "damage"];
const r2 = (v) => Math.round(v * 100) / 100;
const roundAll = (_, v) => (typeof v === "number" ? r2(v) : v);
export function encodeSnap(s) {
  return {
    t: "s",
    time: r2(s.time),
    phase: s.phase,
    winner: s.winner,
    fd: s.finishDeadline,
    b: s.boxes.map((b) => Math.round(b.cd * 10) / 10),
    h: s.hazards,
    r: s.racers.map((r) => [
      ...NUM.map((k) => r2(r[k] || 0)),
      (r.air ? 1 : 0) | (r.drift ? 2 : 0) | (r.wrong ? 4 : 0) | (r.ai ? 8 : 0),
      r.boostKind || "",
      r.magnetTarget || "",
      r.items,
      r.rank,
      r.lap,
      r.finish === null ? -1 : r2(r.finish),
    ]),
  };
}
export function decodeSnap(m, base) {
  // base: last full snapshot (static racer fields: id, name, color …)
  const racers = m.r.map((a, i) => {
    const r = { ...base.racers[i] };
    NUM.forEach((k, j) => (r[k] = a[j]));
    let j = NUM.length;
    const f = a[j++];
    r.air = !!(f & 1);
    r.drift = !!(f & 2);
    r.wrong = !!(f & 4);
    r.ai = !!(f & 8);
    r.boostKind = a[j++];
    r.magnetTarget = a[j++] || null;
    r.items = a[j++];
    r.rank = a[j++];
    r.lap = a[j++];
    r.finish = a[j] < 0 ? null : a[j];
    return r;
  });
  return {
    ...base,
    time: m.time,
    phase: m.phase,
    winner: m.winner,
    finishDeadline: m.fd,
    boxes: m.b.map((cd, id) => ({ id, cd })),
    hazards: m.h,
    racers,
  };
}

// ------------------------------------------------------------ HOST
export class P2PHost {
  constructor({ db, ice, name, kart, cfg, on }) {
    this.db = db;
    this.ice = ice;
    this.name = name;
    this.kart = safeKart(kart);
    this.cfg = cfg; // { map, laps, count, difficulty }
    this.on = on; // { lobby(list), input(gid, input), left(gid), status(msg) }
    this.id = "h-" + makeId();
    this.peers = new Map();
    this.state = "lobby";
    this.sendClock = 0;
    this.lastEv = 0;
  }
  /** server clock via a throw-away write (avoids PC clock differences) */
  async serverNow(code) {
    const r = await this.db.put(`rooms/${code}/joins/_t`, { name: "_", t: { ".sv": "timestamp" } });
    const t = typeof r?.t === "number" ? r.t : (await this.db.get(`rooms/${code}/joins/_t`))?.t;
    await this.db.del(`rooms/${code}/joins/_t`);
    return t ?? Date.now();
  }
  async open(wanted) {
    let code = wanted;
    for (let i = 0; i < 6; i++) {
      if (!code) code = makeCode();
      const info = await this.db.get(`rooms/${code}/info`);
      if (info && (await this.serverNow(code)) - (info.alive || info.created || 0) < ALIVE_MS) {
        if (wanted) throw Error(`방 번호 ${code} 는 지금 사용 중입니다. 다른 번호를 입력하세요.`);
        code = null;
        continue;
      }
      break;
    }
    if (!code) throw Error("방 번호를 만들 수 없습니다");
    this.code = code;
    await this.db.put(`rooms/${this.code}`, { info: this.info() });
    this.stopJoins = this.db.listen(`rooms/${this.code}/joins`, (d) => this.onJoins(d || {}));
    this.heart = setInterval(() => this.db.patch(`rooms/${this.code}/info`, { alive: { ".sv": "timestamp" } }).catch(() => {}), 15000);
    this.lobbyTick = setInterval(() => this.state === "lobby" && this.connected().length && this.emitLobby(false), 2000); // ping refresh
    this.unload = () => this.db.del(`rooms/${this.code}`, true);
    addEventListener("pagehide", this.unload);
    this.emitLobby();
    return this.code;
  }
  /** room disappears from Firebase (nobody can join any more); P2P links stay until players leave */
  destroyRoom() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.heart);
    clearInterval(this.lobbyTick);
    this.stopJoins?.();
    this.db.del(`rooms/${this.code}`);
  }
  info() {
    return { ...this.cfg, host: this.name, state: this.state, n: 1 + this.connected().length, created: { ".sv": "timestamp" }, alive: { ".sv": "timestamp" } };
  }
  connected() {
    return [...this.peers.values()].filter((p) => p.open);
  }
  players() {
    return [
      { id: this.id, name: this.name, kart: this.kart, online: true, rtt: 0 },
      ...[...this.peers.values()].map((p) => ({ id: p.id, name: p.name, kart: p.kart, online: p.open, rtt: p.rtt ?? null })),
    ];
  }
  /** fb=false: only refresh the players' screens (ping), no Firebase write */
  emitLobby(fb = true) {
    const list = this.players();
    this.on.lobby(list);
    if (this.state === "lobby") for (const p of this.connected()) send(p.rel, { t: "lobby", players: list, cfg: this.cfg, host: this.id });
    if (fb && !this.destroyed) this.db.patch(`rooms/${this.code}/info`, { n: 1 + this.connected().length, state: this.state, map: this.cfg.map, laps: this.cfg.laps }).catch(() => {});
  }
  /** host changed the map in the lobby */
  setMap(map) {
    if (this.state !== "lobby") return;
    this.cfg = { ...this.cfg, map };
    this.emitLobby();
  }
  /** "한 판 더": everyone goes back to this room's lobby */
  rematch() {
    if (this.destroyed) return false;
    this.state = "lobby";
    this.startMsg = null;
    this.sentFinal = false;
    this.emitLobby();
    return true;
  }
  /** host → owners: effects decided by the host (hits, shield, boosters) */
  sendFx(list) {
    const by = new Map();
    for (const { to, ...fx } of list) (by.get(to) || by.set(to, []).get(to)).push(fx);
    for (const [to, f] of by) {
      const p = this.peers.get(to);
      if (p?.open) send(p.rel, { t: "fx", f });
    }
  }
  onJoins(joins) {
    for (const [gid, j] of Object.entries(joins)) {
      if (this.peers.has(gid) || gid.startsWith("_") || !j || typeof j !== "object") continue;
      if (this.state !== "lobby") {
        this.db.put(`rooms/${this.code}/signal/${gid}/reject`, "started");
        this.db.del(`rooms/${this.code}/joins/${gid}`);
        continue;
      }
      if (this.peers.size + 1 >= this.cfg.count) {
        this.db.put(`rooms/${this.code}/signal/${gid}/reject`, "full");
        this.db.del(`rooms/${this.code}/joins/${gid}`);
        continue;
      }
      this.connect(gid, String(j.name || "GUEST").slice(0, 16), safeKart(j.kart));
    }
  }
  async connect(gid, name, kart) {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const p = { id: gid, name, kart, pc, open: false, rel: pc.createDataChannel("rel", { ordered: true }), fast: pc.createDataChannel("fast", { ordered: false, maxRetransmits: 0 }) };
    this.peers.set(gid, p);
    this.on.status?.(`${name} 연결 중…`);
    const onMsg = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === "in") this.on.input(gid, m.i);
      else if (m.t === "st") this.on.state?.(gid, m.s, m.l);
      else if (m.t === "gauge") this.on.gauge?.(gid, Math.min(2, +m.n || 1));
      else if (m.t === "rev") this.on.relay?.(gid, m.e);
      else if (m.t === "ping") {
        send(p.rel, { t: "pong", c: m.c });
        if (typeof m.r === "number" && Number.isFinite(m.r)) p.rtt = Math.round(m.r * 1000);
      } else if (m.t === "leave") this.drop(gid);
    };
    p.rel.onmessage = p.fast.onmessage = onMsg;
    p.rel.onopen = () => {
      p.open = true;
      this.on.status?.(`${name} 입장`);
      send(p.rel, { t: "hello", you: gid });
      this.emitLobby();
      this.db.del(`rooms/${this.code}/signal/${gid}`);
      this.db.del(`rooms/${this.code}/joins/${gid}`);
      if (this.state === "racing" && this.startMsg) send(p.rel, this.startMsg);
    };
    pc.onconnectionstatechange = () => {
      if (["failed", "closed"].includes(pc.connectionState)) this.drop(gid);
    };
    p.timeout = setTimeout(() => {
      if (!p.open) {
        this.on.status?.(`${name} 연결 실패 (네트워크가 P2P를 막고 있을 수 있음)`);
        this.drop(gid);
      }
    }, 20000);
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await iceDone(pc);
      await this.db.put(`rooms/${this.code}/signal/${gid}/offer`, { type: "offer", sdp: pc.localDescription.sdp });
      p.stopSig = this.db.listen(`rooms/${this.code}/signal/${gid}/answer`, async (a) => {
        if (!a || !a.sdp || pc.remoteDescription) return;
        p.stopSig?.();
        await pc.setRemoteDescription({ type: "answer", sdp: a.sdp });
      });
    } catch (e) {
      console.warn(e);
      this.drop(gid);
    }
  }
  drop(gid) {
    const p = this.peers.get(gid);
    if (!p) return;
    this.peers.delete(gid);
    clearTimeout(p.timeout);
    p.stopSig?.();
    try {
      p.pc.close();
    } catch {}
    if (!this.destroyed) {
      this.db.del(`rooms/${this.code}/signal/${gid}`);
      this.db.del(`rooms/${this.code}/joins/${gid}`);
    }
    if (p.open) this.on.left(gid, p.name);
    if (this.destroyed) return;
    // everyone else left during a race → close the room
    if (this.state === "racing" && !this.connected().length) this.destroyRoom();
    this.emitLobby();
  }
  humans() {
    return [{ id: this.id, name: this.name, kart: this.kart }, ...this.connected().map((p) => ({ id: p.id, name: p.name, kart: p.kart }))];
  }
  start(snap) {
    this.state = "racing";
    this.sentFinal = false;
    this.lastEv = snap.events?.length ? snap.events.at(-1).id : 0;
    const { events, ...full } = snap;
    this.startMsg = JSON.stringify({ t: "start", snap: full }, roundAll);
    for (const p of this.connected()) send(p.rel, this.startMsg);
    this.emitLobby();
  }
  /** call every frame with the latest snapshot */
  tick(snap, dt) {
    const ev = (snap.events || []).filter((e) => e.id > this.lastEv);
    if (ev.length) {
      this.lastEv = ev.at(-1).id;
      const msg = JSON.stringify({ t: "ev", e: ev }, roundAll);
      for (const p of this.connected()) send(p.rel, msg);
    }
    this.sendClock += dt;
    const final = snap.phase === "results";
    if (this.sendClock < 1 / SEND_HZ && !final) return;
    this.sendClock = 0;
    const msg = JSON.stringify(encodeSnap(snap), roundAll);
    if (final) {
      if (this.sentFinal) return;
      this.sentFinal = true;
      for (const p of this.connected()) send(p.rel, msg);
      this.state = "results"; // the room stays open for "한 판 더"; it closes when the host leaves
      this.emitLobby();
      return;
    }
    for (const p of this.connected()) if (p.fast.bufferedAmount < 65536) send(p.fast, msg);
  }
  close() {
    for (const p of this.connected()) send(p.rel, { t: "bye" });
    for (const gid of [...this.peers.keys()]) this.drop(gid);
    removeEventListener("pagehide", this.unload);
    this.destroyRoom();
  }
}

// ------------------------------------------------------------ GUEST
export class P2PGuest {
  constructor({ db, ice, name, kart, on }) {
    this.db = db;
    this.ice = ice;
    this.name = name;
    this.kart = safeKart(kart);
    this.on = on; // { lobby(list, cfg, hostId), start(snap), snap(snap), events(list), bye(msg), status(msg) }
    this.id = "g-" + makeId();
    this.base = null;
    this.inClock = 0;
    this.stClock = 0;
    this.events = [];
    this.rttS = 0.1;
  }
  rtt() {
    return this.rttS;
  }
  async join(code) {
    this.code = code;
    const knock = await this.db.put(`rooms/${code}/joins/${this.id}`, { name: this.name, kart: this.kart, t: { ".sv": "timestamp" } });
    const T = typeof knock?.t === "number" ? knock.t : ((await this.db.get(`rooms/${code}/joins/${this.id}`))?.t ?? Date.now());
    const info = await this.db.get(`rooms/${code}/info`);
    const bad = !info || T - (info.alive || info.created || 0) > ALIVE_MS ? "방을 찾을 수 없습니다. 방 번호를 확인하세요." : info.state !== "lobby" ? "이미 레이스가 시작된 방입니다." : info.n >= info.count ? "방이 가득 찼습니다." : "";
    if (bad) {
      await this.db.del(`rooms/${code}/joins/${this.id}`);
      if (!info) await this.db.del(`rooms/${code}`); // remove the empty node we just created
      throw Error(bad);
    }
    this.cfg = info;
    this.unload = () => {
      this.db.del(`rooms/${this.code}/joins/${this.id}`, true);
      send(this.rel, { t: "leave" });
    };
    addEventListener("pagehide", this.unload);
    return new Promise((resolve, reject) => {
      const fail = (msg) => {
        this.close(false);
        reject(Error(msg));
      };
      const timer = setTimeout(() => fail("연결 시간 초과 — 방장이 없거나 네트워크가 P2P 연결을 막고 있습니다."), 25000);
      this.stopSig = this.db.listen(`rooms/${code}/signal/${this.id}`, async (s) => {
        if (!s) return;
        if (s.reject) {
          clearTimeout(timer);
          return fail(s.reject === "full" ? "방이 가득 찼습니다." : "이미 레이스가 시작된 방입니다.");
        }
        if (!s.offer || this.pc) return;
        const pc = (this.pc = new RTCPeerConnection({ iceServers: this.ice }));
        pc.ondatachannel = (e) => {
          const ch = e.channel;
          this[ch.label] = ch;
          ch.onmessage = (ev) => this.onMsg(ev.data);
          if (ch.label === "rel")
            ch.onopen = () => {
              clearTimeout(timer);
              this.stopSig?.();
              this.pinger = setInterval(() => send(this.rel, { t: "ping", c: performance.now(), r: Math.round(this.rttS * 1000) / 1000 }), 1000);
              resolve();
            };
          ch.onclose = () => this.lost();
        };
        pc.onconnectionstatechange = () => {
          if (["failed", "closed"].includes(pc.connectionState)) this.lost();
        };
        try {
          await pc.setRemoteDescription({ type: "offer", sdp: s.offer.sdp });
          await pc.setLocalDescription(await pc.createAnswer());
          await iceDone(pc);
          await this.db.put(`rooms/${code}/signal/${this.id}/answer`, { type: "answer", sdp: pc.localDescription.sdp });
        } catch (e) {
          clearTimeout(timer);
          fail("WebRTC 연결 실패: " + e.message);
        }
      });
    });
  }
  onMsg(data) {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.t === "hello") this.id = m.you;
    else if (m.t === "lobby") {
      this.base = null;
      this.on.lobby(m.players, m.cfg, m.host);
    } else if (m.t === "start") {
      this.events.length = 0;
      this.base = { ...m.snap, events: this.events };
      this.on.start(this.base);
    } else if (m.t === "s" && this.base) {
      this.base = { ...decodeSnap(m, this.base), events: this.events };
      this.on.snap(this.base);
    } else if (m.t === "ev" && this.base) {
      this.events.push(...m.e);
      if (this.events.length > 160) this.events.splice(0, this.events.length - 160);
    } else if (m.t === "fx") {
      if (Array.isArray(m.f)) this.on.fx?.(m.f);
    } else if (m.t === "pong") {
      const r = (performance.now() - m.c) / 1000;
      this.rttS = this.rttS * 0.8 + r * 0.2;
    } else if (m.t === "bye") this.lost("방장이 방을 닫았습니다.");
  }
  lost(msg = "방장과의 연결이 끊어졌습니다.") {
    if (this.closed) return;
    this.closed = true;
    this.on.bye(msg);
    this.close(false);
  }
  /** inputs: sent the moment they change (unreliable channel) + 20 Hz heartbeat; item/reset presses also reliably */
  input(i, dt, cmdChanged) {
    this.inClock += dt;
    const key = `${i.gas}${i.brake}${i.steer}${i.drift}${i.use}${i.use2}${i.reset}`;
    if (cmdChanged) send(this.rel, { t: "in", i });
    if (key !== this.lastKey || this.inClock >= 0.05) {
      this.lastKey = key;
      this.inClock = 0;
      send(this.fast || this.rel, { t: "in", i });
    }
  }
  /** owner mode: my kart's state (unreliable, ~30 Hz) */
  sendState(st, dt) {
    this.stClock += dt;
    if (!st || this.stClock < 1 / STATE_HZ) return;
    this.stClock = 0;
    send(this.fast || this.rel, { t: "st", s: st, l: Math.round(Math.min(0.3, this.rttS / 2) * 1000) / 1000 });
  }
  /** owner mode: reliable extras — drift-gauge boosters and movement events to show to everyone */
  sendOut(o) {
    if (o.gauge) send(this.rel, { t: "gauge", n: o.gauge });
    if (o.ev.length) send(this.rel, { t: "rev", e: o.ev });
  }
  close(notify = true) {
    this.closed = true;
    clearInterval(this.pinger);
    if (notify) send(this.rel, { t: "leave" });
    this.stopSig?.();
    removeEventListener("pagehide", this.unload);
    this.db.del(`rooms/${this.code}/joins/${this.id}`);
    setTimeout(() => {
      try {
        this.pc?.close();
      } catch {}
    }, 100);
  }
}
