import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createRace, step, setInput, snapshot, MAPS, clamp } from "./public/core.mjs";
const root = path.dirname(fileURLToPath(import.meta.url)),
  pub = path.join(root, "public"),
  rooms = new Map();
const port = Number(process.env.PORT) || 8787;
const token = () => randomBytes(16).toString("hex"),
  code = () => randomBytes(3).toString("hex").toUpperCase();
const json = (res, obj, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
};
const safeName = (x) =>
  String(x || "RACER")
    .trim()
    .slice(0, 16) || "RACER";
function state(r) {
  return {
    code: r.code,
    host: r.host,
    map: r.map,
    count: r.count,
    laps: r.laps,
    difficulty: r.difficulty,
    players: [...r.players.values()].map(({ id, name, online }) => ({ id, name, online })),
    running: !!r.game,
  };
}
function broadcast(r, type, data) {
  for (const p of r.players.values())
    if (p.stream && !p.stream.destroyed && !p.stream.writableNeedDrain) p.stream.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}
function lobby(r) {
  broadcast(r, "lobby", state(r));
}
async function body(req) {
  let s = "";
  for await (const c of req) {
    s += c;
    if (s.length > 4096) throw Error("요청이 너무 큽니다");
  }
  return JSON.parse(s || "{}");
}
const auth = (r, id, key) => {
  const p = r?.players.get(id);
  return p && p.key === key ? p : null;
};
const mimes = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://localhost"),
      a = u.pathname;
    if (a === "/api/health")
      return json(res, {
        ok: true,
        rooms: rooms.size,
        threeLocal: fs.existsSync(path.join(pub, "vendor/three.module.min.js")),
      });
    if (a === "/api/events" && req.method === "GET") {
      const r = rooms.get(u.searchParams.get("room")),
        p = auth(r, u.searchParams.get("id"), u.searchParams.get("key"));
      if (!p) return json(res, { error: "방 인증 실패" }, 403);
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write(": connected\n\n");
      if (p.stream) p.stream.end();
      p.stream = res;
      p.online = true;
      p.seen = Date.now();
      lobby(r);
      if (r.game) res.write(`event: race\ndata: ${JSON.stringify(snapshot(r.game))}\n\n`);
      res.on("close", () => {
        if (p.stream === res) {
          p.stream = null;
          p.online = false;
          p.seen = Date.now();
          lobby(r);
        }
      });
      return;
    }
    if (a.startsWith("/api/") && req.method === "POST") {
      const b = await body(req);
      if (a === "/api/create" || a === "/api/join") {
        let r;
        if (a === "/api/create") {
          if (rooms.size >= 100) return json(res, { error: "서버 방 한도" }, 503);
          let c = String(b.room || "").toUpperCase();
          if (c && !/^[A-Z0-9]{2,10}$/.test(c)) return json(res, { error: "방 번호는 영문/숫자 2~10자" }, 400);
          if (c && rooms.has(c)) return json(res, { error: `방 번호 ${c} 는 사용 중입니다` }, 409);
          while (!c || rooms.has(c)) c = code();
          r = {
            code: c,
            host: null,
            map: MAPS.some((m) => m.id === b.map) ? b.map : "garden",
            count: clamp(Math.trunc(Number(b.count) || 8), 2, 8),
            laps: clamp(Math.trunc(Number(b.laps) || 3), 1, 5),
            difficulty: ["easy", "normal", "hard"].includes(b.difficulty) ? b.difficulty : "normal",
            players: new Map(),
            game: null,
            created: Date.now(),
          };
          rooms.set(c, r);
        } else {
          r = rooms.get(String(b.room || "").toUpperCase());
          if (!r || r.game || r.players.size >= r.count) return json(res, { error: "입장 가능한 방이 없습니다." }, 409);
        }
        const p = { id: token().slice(0, 12), key: token(), name: safeName(b.name), online: false, seen: Date.now(), stream: null };
        r.players.set(p.id, p);
        if (!r.host) r.host = p.id;
        lobby(r);
        return json(res, { ...state(r), id: p.id, key: p.key });
      }
      const r = rooms.get(String(b.room || "").toUpperCase()),
        p = auth(r, b.id, b.key);
      if (!p) return json(res, { error: "인증 실패" }, 403);
      p.seen = Date.now();
      if (a === "/api/start") {
        if (r.host !== p.id || r.game) return json(res, { error: "방장만 시작할 수 있습니다." }, 409);
        r.game = createRace(
          r.map,
          [...r.players.values()].map(({ id, name }) => ({ id, name })),
          r.count,
          r.laps,
          r.difficulty,
        );
        lobby(r);
        broadcast(r, "race", snapshot(r.game));
        return json(res, { ok: true });
      }
      if (a === "/api/input") {
        if (r.game) {
          setInput(r.game, p.id, b.input);
          p.lastInput = Date.now();
        }
        return json(res, { ok: true });
      }
      if (a === "/api/leave") {
        p.stream?.end();
        r.players.delete(p.id);
        if (r.game) {
          const racer = r.game.racers.find((x) => x.id === p.id);
          if (racer) {
            racer.ai = true;
            racer.name += " (AI)";
          }
        }
        if (r.host === p.id) r.host = r.players.keys().next().value;
        if (!r.players.size) rooms.delete(r.code);
        else lobby(r);
        return json(res, { ok: true });
      }
      return json(res, { error: "unknown API" }, 404);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, { error: "method" }, 405);
    const base = pub,
      rel = a === "/" ? "index.html" : decodeURIComponent(a.slice(1));
    const file = path.resolve(base, rel);
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return json(res, { error: "not found" }, 404);
    res.writeHead(200, { "Content-Type": mimes[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!res.headersSent) json(res, { error: e.message }, 400);
    else res.end();
  }
});
let ticks = 0;
setInterval(() => {
  ticks++;
  for (const r of rooms.values()) {
    if (r.game) {
      for (const p of r.players.values())
        if (Date.now() - (p.lastInput || p.seen) > 1100) {
          setInput(r.game, p.id, { gas: 0, brake: 0, steer: 0, ...r.game.racers.find((x) => x.id === p.id)?.last });
          if (!p.online && Date.now() - p.seen > 15000) {
            const x = r.game.racers.find((x) => x.id === p.id);
            if (x) x.ai = true;
          }
        }
      step(r.game, 1 / 30);
      if (ticks % 2 === 0) broadcast(r, "race", snapshot(r.game));
    }
    if (ticks % 300 === 0) {
      for (const p of r.players.values())
        if (!p.online && Date.now() - p.seen > 120000) {
          r.players.delete(p.id);
          if (r.host === p.id) r.host = r.players.keys().next().value;
        }
      if (!r.players.size) rooms.delete(r.code);
      else broadcast(r, "ping", {});
    }
  }
}, 1000 / 30);
server.listen(port, "0.0.0.0", () => console.log(`TURBO KART | http://localhost:${port} | LAN: http://<PC-IP>:${port}`));
