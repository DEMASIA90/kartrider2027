import { KARTS, STAT_LABELS, getKart, safeKart } from "./karts.mjs";
import { MAPS, ITEMS, createRace, step, setInput, snapshot, makeTrack, clamp } from "./core.mjs";
import { createVisual, drawMap, hex, setBoxLocations } from "./visual.mjs";
import { RTDB, P2PHost, P2PGuest, validCode } from "./p2p.mjs";
import { NetSync } from "./netsync.mjs";
import { FIREBASE, ICE_SERVERS } from "./firebase-config.js";

const $ = (id) => document.getElementById(id),
  show = (id, v) => $(id).classList.toggle("hidden", !v);
let selectedKart = "standard", draftKart = "standard";
let selected = "village",
  visual,
  local,
  net = null,
  stream = null,
  game = null,
  mode = "menu",
  myId = "local",
  track,
  preview,
  last = performance.now(),
  acc = 0,
  hudClock = 0,
  seq = 0,
  toastUntil = 0,
  bannerUntil = 0,
  sendClock = 0,
  inflight = false,
  muted = true,
  audio,
  engineOsc,
  engineGain,
  lastCount = "",
  roulette = null,
  sync = null,
  flashT = 0;

// ------------------------------------------------------------------ input
// Physical key codes (e.code) so Korean IME / layouts don't matter.
const keys = new Set(),
  touch = new Set();
const input = { gas: 0, brake: 0, steer: 0, drift: false, use: 0, use2: 0, swap: 0, reset: 0 };
const keyMap = {
  ArrowUp: "gas",
  KeyW: "gas",
  ArrowDown: "brake",
  KeyS: "brake",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ShiftLeft: "drift",
  ShiftRight: "drift",
  Digit1: "use",
  Numpad1: "use",
  Digit2: "use2",
  Numpad2: "use2",
  KeyR: "reset",
};
// fallback for browsers / IMEs that report an empty e.code
const legacy = { 38: "ArrowUp", 40: "ArrowDown", 37: "ArrowLeft", 39: "ArrowRight", 16: "ShiftLeft", 49: "Digit1", 50: "Digit2", 97: "Numpad1", 98: "Numpad2", 82: "KeyR", 87: "KeyW", 65: "KeyA", 83: "KeyS", 68: "KeyD" };
const codeOf = (e) => e.code || legacy[e.keyCode] || "";
const commands = new Set(["use", "use2", "reset"]);
function activate(k) {
  if (!commands.has(k)) return;
  input[k]++;
  // instant local feedback (the result arrives with the next simulation step)
  if (k === "use") pulse($("slot0"));
  if (k === "use2") pulse($("slot1"));
}
function pulse(el) {
  el.classList.remove("press");
  void el.offsetWidth;
  el.classList.add("press");
}
function onKeyDown(e) {
  if (mode !== "race") return;
  const code = codeOf(e),
    k = keyMap[code];
  if (!k) return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat && !keys.has(code)) activate(k);
  keys.add(code);
}
function onKeyUp(e) {
  const code = codeOf(e);
  keys.delete(code);
  // keyup can trigger browser menus or focused buttons — swallow during a race
  if (mode === "race" && keyMap[code]) {
    e.preventDefault();
    e.stopPropagation();
  }
}
window.addEventListener("keydown", onKeyDown, { capture: true });
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape") goBack();
});
window.addEventListener("keyup", onKeyUp, { capture: true });
window.addEventListener("blur", () => {
  keys.clear();
  touch.clear();
  document.querySelectorAll("#touch button").forEach((b) => b.classList.remove("active"));
  stick.id = null;
  stick.nx = stick.ny = 0;
});
// accidental Ctrl+W during a race (cannot be blocked by pages) → ask before leaving
window.addEventListener("beforeunload", (e) => {
  if (mode === "race") {
    e.preventDefault();
    e.returnValue = "";
  }
});
for (const b of document.querySelectorAll("#touch button")) {
  const k = b.dataset.key;
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    if (!touch.has(k)) activate(k);
    touch.add(k);
    b.classList.add("active");
  });
  const up = () => {
    touch.delete(k);
    b.classList.remove("active");
  };
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
  b.addEventListener("lostpointercapture", up);
}
// ---- right-thumb analog stick (fixed in place; touch anywhere on the right side, direction is measured from its center)
const stick = { id: null, nx: 0, ny: 0 };
{
  const zone = document.getElementById("stick"),
    base = zone.querySelector(".stick-base"),
    knob = base.querySelector("em");
  const move = (e) => {
    const r = base.getBoundingClientRect(),
      R = r.width * 0.42;
    let dx = e.clientX - (r.left + r.width / 2),
      dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx *= R / d;
      dy *= R / d;
    }
    stick.nx = dx / R;
    stick.ny = dy / R;
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    zone.classList.toggle("up", stick.ny < -0.3);
    zone.classList.toggle("down", stick.ny > 0.35);
  };
  const end = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.id = null;
    stick.nx = stick.ny = 0;
    knob.style.transform = "translate(-50%, -50%)";
    zone.classList.remove("active", "up", "down");
  };
  zone.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (stick.id !== null) return;
    stick.id = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    zone.classList.add("active");
    move(e);
  });
  zone.addEventListener("pointermove", (e) => e.pointerId === stick.id && move(e));
  zone.addEventListener("pointerup", end);
  zone.addEventListener("pointercancel", end);
  zone.addEventListener("lostpointercapture", end);
}
function readInput() {
  const held = (k) => touch.has(k) || [...keys].some((c) => keyMap[c] === k);
  const dead = (v, d = 0.18) => (Math.abs(v) < d ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - d) / (1 - d)));
  input.gas = held("gas") || stick.ny < -0.3 ? 1 : 0;
  input.brake = held("brake") || stick.ny > 0.35 ? 1 : 0;
  input.steer = clamp(Number(held("left")) - Number(held("right")) - dead(stick.nx), -1, 1);
  input.drift = held("drift");
  return input;
}

// ------------------------------------------------------------------ menu
// Layout choice is local to each client; never affects race simulation.
const pref = { get(k){try{return localStorage.getItem(k)}catch{return null}}, set(k,v){try{localStorage.setItem(k,v)}catch{}} };
selectedKart = safeKart(pref.get('tk-kart'));
let screenMode = pref.get('tk-orientation') === 'landscape' ? 'landscape' : 'portrait';
function applyOrientation() {
  document.body.dataset.orientation=screenMode;
  $('orientation').textContent=screenMode==='portrait'?'세로 모드 ↔':'가로 모드 ↕';
  $('raceOrientation').textContent=screenMode==='portrait'?'↔':'↕';
  $('raceOrientation').title=screenMode==='portrait'?'가로 화면 전환':'세로 화면 전환';
}
function toggleOrientation() { screenMode=screenMode==='portrait'?'landscape':'portrait'; pref.set('tk-orientation',screenMode); applyOrientation(); }
$('orientation').onclick=toggleOrientation; $('raceOrientation').onclick=toggleOrientation; applyOrientation();
const kartCanvases = new Map();
function fallbackThumb(k,canvas) {
  const c=canvas.getContext('2d'); c.fillStyle='#142438';c.fillRect(0,0,320,180);
  c.save(); c.translate(160,90); c.rotate(-.37); c.fillStyle='#080f1b';
  for(const x of [-56,56])for(const y of [-45,45]){c.beginPath();c.roundRect(x-16,y-21,32,42,10);c.fill();}
  c.fillStyle=hex(k.color); c.beginPath();c.roundRect(-43,-76,86,152,['bubble','beetle','roadster'].includes(k.shape)?40:10);c.fill();
  c.fillStyle=hex(k.accent);c.fillRect(-7,-70,14,120);c.fillStyle='#17243b';c.beginPath();c.arc(0,10,24,0,Math.PI*2);c.fill(); c.restore();
}
for(const k of KARTS){
  const b=document.createElement('button');b.className='kart-card';b.type='button';b.dataset.kart=k.id;
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;fallbackThumb(k,canvas);kartCanvases.set(k.id,canvas);
  const text=document.createElement('span');text.innerHTML=`<b>${k.name}</b><small>${k.type}</small>`;b.append(canvas,text);b.onclick=()=>renderGarage(k.id);$('kartGrid').append(b);
}
function copyThumb(id,to){const from=kartCanvases.get(id);to.getContext('2d').drawImage(from,0,0,to.width,to.height);}
function refreshSelected(){const k=getKart(selectedKart);$('selectedKartName').textContent=k.name+' · '+k.type;copyThumb(k.id,$('selectedKartThumb'));}
function renderGarage(id){
  const k=getKart(id);draftKart=k.id;copyThumb(k.id,$('garagePreview'));
  $('garageType').textContent=k.type+' / STAT 30';$('garageName').textContent=k.name;$('garageDesc').textContent=k.desc;
  $('garageStats').replaceChildren(...STAT_LABELS.map((label,i)=>{const row=document.createElement('div');row.className='stat-row';row.innerHTML=`<span>${label}</span><div class="stat-track"><i style="width:${k.stats[i]*10}%"></i></div><b>${k.stats[i]}</b>`;return row;}));
  document.querySelectorAll('.kart-card').forEach(b=>{const sel=b.dataset.kart===id;b.classList.toggle('selected',sel);b.setAttribute('aria-pressed',String(sel));});
}
let thumbsReady=false;
$('kartBtn').onclick=()=>{
  if(!thumbsReady&&visual?.kartThumbnails){try{visual.kartThumbnails(KARTS.map(k=>[k,kartCanvases.get(k.id)]));thumbsReady=true;refreshSelected();}catch(e){console.warn('Garage thumbnails:',e);}}
  renderGarage(selectedKart);show('kartPicker',true);
};
$('kartClose').onclick=()=>show('kartPicker',false);
$('kartPicker').onclick=e=>{if(e.target===$('kartPicker'))show('kartPicker',false);};
$('kartApply').onclick=()=>{selectedKart=draftKart;pref.set('tk-kart',selectedKart);refreshSelected();show('kartPicker',false);if(visual)menuMap(selected);};
refreshSelected();

function configure() {
  return {
    name: $("name").value.trim() || "RACER",
    kart: selectedKart,
    map: selected,
    count: +$("count").value,
    laps: +$("laps").value,
    difficulty: $("difficulty").value,
  };
}
function setMap(id, source) {
  track = makeTrack(id);
  const sample = source || createRace(id, [{ id: "local", name: "RACER" }], 1);
  setBoxLocations(sample.boxes);
  visual.build(track);
}
function menuMap(id) {
  selected = id;
  document.querySelectorAll(".map-card").forEach((b) => b.classList.toggle("selected", b.dataset.id === id));
  const m = MAPS.find((x) => x.id === id);
  $("mapBtn").querySelector("b").textContent = `${m.name} · ${m.level}`;
  drawMap($("mapBtn").querySelector("canvas"), makeTrack(id), [], "", true);
  preview = createRace(id, [{ id: "local", name: $("name").value || "RACER", kart: selectedKart }], 1, 3);
  setMap(id, preview);
}
// map cards: side panel (PC) + pop-up picker (phone)
for (const host of [$("maps"), $("mapGrid")])
  for (const m of MAPS) {
    const b = document.createElement("button");
    b.className = "map-card";
    b.dataset.id = m.id;
    const cv = document.createElement("canvas");
    cv.width = 220;
    cv.height = 150;
    drawMap(cv, makeTrack(m.id), [], "", true);
    const info = document.createElement("div");
    info.innerHTML = `<b>${m.name}</b><small>${m.en}</small><em>${m.desc || ""}</em><small class="level">${m.level}</small>`;
    b.append(cv, info);
    b.onclick = () => {
      menuMap(m.id);
      show("mapPicker", false);
    };
    host.append(b);
  }
$("mapBtn").onclick = () => show("mapPicker", true);
$("mapClose").onclick = () => show("mapPicker", false);
$("mapPicker").onclick = (e) => e.target === $("mapPicker") && show("mapPicker", false);
$("difficulty").value = "normal";
// graphics always start on "low" (change it in the menu if your PC is fast)
$("quality").value = new URLSearchParams(location.search).get("q") || "low";
$("quality").onchange = () => {
  visual?.setQuality?.($("quality").value);

};


function view(next) {
  if (next !== "race" && engineGain) engineGain.gain.value = 0;
  mode = next;
  show("menu", next === "menu");
  show("lobby", next === "lobby");
  show("hud", next === "race");
  show("results", next === "results");
  document.body.classList.toggle("racing", next === "race");
  keys.clear();
  touch.clear();
  // a focused button would otherwise eat Space / Enter during the race
  if (next === "race") document.activeElement?.blur?.();
  if (next !== "race") document.body.className = document.body.className.replace(/\bfx-\S+/g, "").trim();
}
function begin(s, id, kind, source) {
  myId = id;
  sync = null;
  game = s;
  seq = s.events?.length ? s.events.at(-1).id : 0;
  toastUntil = bannerUntil = 0;
  input.use = input.use2 = input.swap = input.reset = 0;
  acc = 0;
  lastCount = "";
  setMap(s.map, source);
  view("race");
  $("mapTitle").textContent = track.en;
  $("total").textContent = s.racers.length;
  $("lapTotal").textContent = `/${s.laps} LAP`;
  for (const id of ["feed", "toast", "banner", "warn"]) $(id).textContent = "";
  $("leaderboard").replaceChildren();
  for (const i of [0, 1]) $("slot" + i).dataset.item = "x";
  hud(s);
}
// HUD buttons must never take keyboard focus — otherwise Space would also "click" ♫ / ↻ / × on keyup
for (const el of document.querySelectorAll("#hud button, .slot")) {
  el.tabIndex = -1;
  el.addEventListener("mousedown", (e) => e.preventDefault());
}
$("resetKart").onclick = () => activate("reset");
$("slot0").onclick = () => activate("use");
$("slot1").onclick = () => activate("use2");
$("solo").onclick = () => {
  const c = configure();
  local = createRace(c.map, [{ id: "local", name: c.name, kart: c.kart }], c.count, c.laps, c.difficulty);
  begin(snapshot(local), "local", "solo", local);
};

// ------------------------------------------------------------------ online
// "p2p": Firebase(signaling) + WebRTC, works on GitHub Pages / Firebase Hosting (host's browser runs the race)
// "server": node server.mjs (LAN / own server).   null: solo only
const params = new URLSearchParams(location.search);
const dbURL = params.get("rtdb") || FIREBASE.databaseURL;
const iceServers = params.get("ice") === "none" ? [] : ICE_SERVERS;
const db = dbURL ? new RTDB(dbURL) : null;
let onlineMode = null,
  p2p = null,
  roomCode = "";
const isHost = () => p2p instanceof P2PHost,
  isGuest = () => p2p instanceof P2PGuest;
const shareLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

function lobby(s) {
  roomCode = s.code;
  $("roomDisplay").textContent = s.code;
  $("lobbyInfo").textContent = `${MAPS.find((m) => m.id === s.map)?.name} · ${s.laps} LAP · ${s.players.length}/${s.count}명`;
  $("players").replaceChildren();
  for (let i = 0; i < s.count; i++) {
    const p = s.players[i],
      row = document.createElement("div");
    row.className = "player";
    const dot = document.createElement("i");
    dot.style.background = p ? (p.online ? "#dbff50" : "#ffb02e") : "#6e8297";
    const name = document.createElement("span");
    name.textContent = p ? p.name + (p.id === myId ? " (나)" : "") + " · " + getKart(p.kart).name : "AI 자동 충원";
    const info = document.createElement("span");
    info.textContent = p?.id === s.host ? "HOST" : p ? (p.online ? "READY" : "연결 중…") : "BOT";
    row.append(dot, name, info);
    $("players").append(row);
  }
  const amHost = s.host === myId;
  $("startOnline").disabled = !amHost || s.running;
  $("startOnline").textContent = amHost ? "레이스 시작 ▶" : "방장이 시작할 때까지 대기";
  $("copyCode").textContent = onlineMode === "p2p" ? "초대 링크 복사" : "방 코드 복사";
}
function lobbyStatus(t) {
  $("lobbyStatus").textContent = t;
}
function backToMenu(msg = "") {
  p2p = null;
  sync = null;
  local = null;
  game = null;
  myId = "local";
  view("menu");
  menuMap(selected);
  report(msg);
}

async function connect(kind) {
  if (!visual || !onlineMode) return;
  if (onlineMode === "server") return connectServer(kind);
  const c = configure();
  const code = $("roomcode").value.trim().toUpperCase();
  if (kind === "join" && !validCode(code)) return report("방 번호를 입력하세요 (영문/숫자 2~10자).");
  if (kind === "create" && !validCode(code)) {
    $("roomcode").focus();
    return report("방 번호를 먼저 정해 주세요 (영문/숫자 2~10자, 예: KART27).");
  }
  report(kind === "create" ? "방 만드는 중…" : "방장에게 연결 중… (최대 25초)");
  for (const id of ["create", "join"]) $(id).disabled = true;
  try {
    if (kind === "create") {
      const host = new P2PHost({
        db,
        ice: iceServers,
        name: c.name,
        kart: c.kart,
        cfg: { map: c.map, laps: c.laps, count: c.count, difficulty: c.difficulty },
        on: {
          lobby: (players) => p2p === host && mode === "lobby" && lobby({ code: host.code, host: host.id, ...host.cfg, players, running: false }),
          input: (gid, i) => local && setInput(local, gid, i),
          left: (gid, name) => {
            const r = local?.racers.find((x) => x.id === gid);
            if (r) r.ai = true;
            if (mode === "race") toast(`${name} 연결 끊김 → AI가 대신 주행`, 1600);
            else lobbyStatus(`${name} 퇴장`);
          },
          status: lobbyStatus,
        },
      });
      p2p = host;
      myId = host.id;
      await host.open(code);
      view("lobby");
      lobbyStatus("초대 링크나 방 코드를 친구에게 보내세요.");
      host.emitLobby();
    } else {
      const guest = new P2PGuest({
        db,
        ice: iceServers,
        name: c.name,
        kart: c.kart,
        on: {
          lobby: (players, cfg, hostId) => {
            if (p2p !== guest) return;
            if (mode !== "lobby") {
              local = game = null;
              view("lobby");
            }
            lobby({ code, host: hostId, ...cfg, players, running: false });
            lobbyStatus("연결됨 · 방장이 시작하면 레이스가 시작됩니다.");
          },
          start: (snap) => {
            if (p2p !== guest) return;
            begin(snap, guest.id, "p2p");
            sync = new NetSync(snap, guest.id, { rtt: () => guest.rtt(), events: guest.events });
          },
          snap: (snap) => {
            if (p2p === guest) sync?.push(snap);
          },
          bye: (msg) => {
            if (p2p !== guest) return;
            if (mode === "results") p2p = null; // keep showing the results
            else backToMenu(msg);
          },
        },
      });
      p2p = guest;
      myId = guest.id;
      await guest.join(code);
      if (mode !== "lobby" && mode !== "race") view("lobby");
    }
    report("");
  } catch (e) {
    p2p?.close?.();
    p2p = null;
    myId = "local";
    report(e.message);
  } finally {
    for (const id of ["create", "join"]) $(id).disabled = !onlineMode;
  }
}

// ---- node server mode
async function api(endpoint, body) {
  const r = await fetch("api/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || "서버 오류");
  return j;
}
function auth() {
  return { room: net.code, id: net.id, key: net.key };
}
function report(t) {
  $("notice").textContent = t;
}
async function connectServer(kind) {
  if (!validCode($("roomcode").value.trim().toUpperCase())) return report("방 번호를 입력하세요 (영문/숫자 2~10자).");
  report("서버 연결 중…");
  try {
    const c = configure(),
      s = await api(kind, { ...c, room: $("roomcode").value.trim().toUpperCase() });
    net = s;
    myId = s.id;
    local = null;
    view("lobby");
    lobby(s);
    report("");
    stream = new EventSource("api/events?" + new URLSearchParams(auth()));
    stream.addEventListener("lobby", (e) => lobby(JSON.parse(e.data)));
    stream.addEventListener("race", (e) => {
      const snap = JSON.parse(e.data);
      if (mode === "lobby") {
        begin(snap, net.id, "online");
        sync = new NetSync(snap, net.id, {});
      } else sync?.push(snap);
    });
    stream.onerror = () => {
      if (mode === "lobby") lobbyStatus("연결이 끊어졌습니다. 재연결 중…");
      else if (mode === "race") toast("서버 재연결 중…", 1400);
    };
  } catch (e) {
    report(e.message);
  }
}
$("create").onclick = () => connect("create");
$("join").onclick = () => connect("join");
$("startOnline").onclick = async () => {
  if (isHost()) {
    const c = p2p.cfg;
    local = createRace(c.map, p2p.humans(), c.count, c.laps, c.difficulty);
    const snap = snapshot(local);
    p2p.start(snap);
    begin(snap, p2p.id, "p2p", local);
    return;
  }
  try {
    await api("start", auth());
  } catch (e) {
    lobbyStatus(e.message);
  }
};
$("copyCode").onclick = async () => {
  const text = onlineMode === "p2p" ? shareLink(roomCode) : roomCode;
  try {
    await navigator.clipboard.writeText(text);
    $("copyCode").textContent = "복사 완료!";
  } catch {
    lobbyStatus(text);
  }
};
async function leave() {
  if (p2p) {
    const x = p2p;
    p2p = null;
    x.close();
  }
  if (net) {
    const a = auth();
    stream?.close();
    net = null;
    stream = null;
    try {
      await api("leave", a);
    } catch {}
  }
  backToMenu();
}
$("leave").onclick = leave;
$("exit").onclick = () => goBack();

// ------------------------------------------------------------------ confirm dialog + phone "back" button
let confirmResolve = null;
function askConfirm(text, yes = "확인", no = "취소") {
  $("confirmText").textContent = text;
  $("confirmYes").textContent = yes;
  $("confirmNo").textContent = no;
  show("confirm", true);
  return new Promise((res) => (confirmResolve = res));
}
for (const [id, v] of [["confirmYes", true], ["confirmNo", false]])
  $(id).onclick = () => {
    show("confirm", false);
    armBack();
    confirmResolve?.(v);
    confirmResolve = null;
  };
const confirmOpen = () => !$("confirm").classList.contains("hidden");
// in-app "back": race → (ask) leave · lobby/results → menu · menu → (ask) quit
async function goBack() {
  if (!$("kartPicker").classList.contains("hidden")) return show("kartPicker", false);
  if (!$("mapPicker").classList.contains("hidden")) return show("mapPicker", false);
  if (confirmOpen()) {
    $("confirmNo").click();
    return;
  }
  if (mode === "race") {
    if (await askConfirm(net || p2p ? "레이스를 그만두고 나갈까요?" : "레이스를 그만두고 메뉴로 갈까요?", "나가기")) leave();
  } else if (mode === "lobby" || mode === "results") leave();
  else if (await askConfirm("게임을 종료할까요?", "종료")) quitGame();
}
function quitGame() {
  leavingApp = true;
  window.close(); // works for installed web apps
  history.go(history.state?.tk === "guard" ? -2 : -1); // otherwise leave the page like a normal "back"
  setTimeout(() => {
    leavingApp = false;
    armBack();
    report("브라우저 탭을 닫으면 게임이 종료됩니다.");
  }, 600);
}
// keep one extra history entry on top so the phone's back button is handled by the game.
// (Chrome ignores entries added without a tap, so (re)arm it on user interaction.)
let leavingApp = false;
function armBack() {
  if (leavingApp || history.state?.tk === "guard") return;
  history.pushState({ tk: "guard" }, "");
}
history.replaceState({ tk: "root" }, "");
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, armBack, { capture: true });
addEventListener("popstate", () => {
  if (leavingApp || history.state?.tk === "guard") return;
  armBack();
  goBack();
});
// the room is destroyed when a race ends → everyone returns to the menu
$("retry").onclick = leave;

// ------------------------------------------------------------------ HUD
function time(t) {
  if (t === null) return "DNF";
  t = Math.max(0, t);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}.${String(Math.floor((t % 1) * 100)).padStart(2, "0")}`;
}
function toast(t, ms = 1200, cls = "") {
  $("toast").textContent = t;
  $("toast").className = cls;
  pulse($("toast"));
  toastUntil = performance.now() + ms;
}
function banner(t, ms = 1600) {
  $("banner").textContent = t;
  pulse($("banner"));
  bannerUntil = performance.now() + ms;
}
function sound(type) {
  if (muted || !audio) return;
  const o = audio.createOscillator(),
    g = audio.createGain(),
    t = audio.currentTime;
  const spec = {
    pickup: ["sine", 720, 1300, 0.06],
    use: ["triangle", 420, 200, 0.06],
    explode: ["sawtooth", 110, 40, 0.08],
    finish: ["sine", 880, 1320, 0.07],
    pad: ["square", 300, 900, 0.035],
    jump: ["triangle", 260, 620, 0.05],
    land: ["sine", 140, 60, 0.07],
    instant: ["square", 500, 1400, 0.03],
    count: ["sine", 560, 560, 0.06],
    go: ["sine", 1040, 1040, 0.07],
    splash: ["sine", 900, 200, 0.05],
    noitem: ["square", 160, 140, 0.03],
  }[type] || ["sine", 390, 190, 0.05];
  o.type = spec[0];
  o.frequency.setValueAtTime(spec[1], t);
  o.frequency.exponentialRampToValueAtTime(spec[2], t + 0.17);
  g.gain.setValueAtTime(spec[3], t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(t + 0.27);
}
$("sound").onclick = async () => {
  muted = !muted;
  $("sound").textContent = muted ? "♫" : "♪";
  if (!muted) {
    try {
      if (!audio) {
        audio = new (window.AudioContext || window.webkitAudioContext)();
        engineOsc = audio.createOscillator();
        engineGain = audio.createGain();
        engineOsc.type = "triangle";
        engineGain.gain.value = 0;
        engineOsc.connect(engineGain).connect(audio.destination);
        engineOsc.start();
      }
      await audio.resume();
    } catch {
      muted = true;
    }
  } else if (engineGain) engineGain.gain.value = 0;
};
const driftBtn = document.querySelector('#touch [data-key="drift"]');
const touchItemBtn = [document.querySelector('#touch [data-key="use"]'), document.querySelector('#touch [data-key="use2"]')];
function setSlot(i, k, it) {
  const b = $("slot" + i);
  if (b.dataset.item === k) return;
  // phone: show the item on the 1 / 2 buttons
  touchItemBtn[i].innerHTML = it ? `<span>${it.icon}</span><small>ITEM${i + 1}</small>` : `ITEM${i + 1}`;
  touchItemBtn[i].classList.toggle("full-slot", !!it);
  b.dataset.item = k;
  b.innerHTML = `<small>${i + 1}</small><span>${it ? it.icon : "—"}</span>${it ? `<b>${it.name}</b>` : ""}`;
  b.style.background = it ? `radial-gradient(circle at 50% 35%, ${it.color}88, #0d1d31ee 70%)` : "";
  b.classList.toggle("full", !!it);
}
function slots(r) {
  const now = performance.now();
  for (let i = 0; i < 2; i++) {
    if (roulette && roulette.slot === i && now < roulette.until) {
      const keysList = Object.keys(ITEMS),
        k = keysList[Math.floor(now / 60) % keysList.length];
      setSlot(i, "roll" + k, ITEMS[k]);
      $("slot" + i).classList.add("rolling");
      continue;
    }
    $("slot" + i).classList.remove("rolling");
    setSlot(i, r.items[i] || "", ITEMS[r.items[i]]);
  }
}
function fx(name, on) {
  document.body.classList.toggle("fx-" + name, !!on);
}
function hud(s) {
  const r = s.racers.find((r) => r.id === myId);
  if (!r) return;
  $("rank").textContent = r.rank;
  $("lap").textContent = clamp(Math.floor(Math.max(0, r.progress) / track.length) + 1, 1, s.laps);
  $("timer").textContent = time(s.time);
  $("speed").textContent = String(Math.round(Math.abs(r.speed) * 6.4)).padStart(3, "0");
  $("speedRing").style.setProperty("--speed", `${clamp(Math.abs(r.speed) * 6.4 * 1.1, 0, 360)}deg`);
  $("charge").style.width = `${r.charge * 100}%`;
  $("charge").classList.toggle("full", r.charge >= 0.99);
  driftBtn.style.setProperty("--g", r.charge.toFixed(3));
  driftBtn.classList.toggle("full", r.charge >= 0.99);
  $("status").textContent =
    r.finish !== null
      ? "FINISHED"
      : r.trap
        ? "갇힘! ←→ 연타"
        : r.stun
          ? "HIT!"
          : r.shrink
            ? "축소됨"
            : r.boost
              ? r.boostKind === "instant"
                ? "순간 부스터"
                : r.boostKind === "pad"
                  ? "대쉬 부스터"
                  : "NITRO BOOST"
              : r.air
                ? "AIR!"
                : r.drift
                  ? "DRIFTING"
                  : r.shield
                    ? "SHIELD"
                    : r.speed < 0
                      ? "REVERSE"
                      : "RACING";
  const lb = $("leaderboard");
  lb.replaceChildren();
  for (const p of [...s.racers].sort((a, b) => a.rank - b.rank)) {
    const row = document.createElement("div");
    row.className = "standing" + (p.id === myId ? " me" : "");
    const rk = document.createElement("b");
    rk.textContent = p.rank;
    const dot = document.createElement("i");
    dot.style.background = hex(p.color);
    const name = document.createElement("span");
    name.textContent = p.name;
    const ai = document.createElement("em");
    ai.textContent = p.finish !== null ? "✓" : p.ai ? "AI" : "";
    row.append(rk, dot, name, ai);
    lb.append(row);
  }
  drawMap($("minimap"), track, s.racers, myId);
  // countdown
  const cd = s.time < 0 ? String(Math.ceil(-s.time - 0.2) || "") : s.time < 1 ? "GO!" : "";
  const cdText = r.finish !== null && s.phase !== "results" ? "FINISH!" : cd === "0" ? "" : cd;
  if (cdText !== lastCount) {
    lastCount = cdText;
    $("countdown").textContent = cdText;
    pulse($("countdown"));
    if (cdText === "GO!") sound("go");
    else if (/^\d$/.test(cdText)) sound("count");
  }
  if (s.winner && r.finish === null && s.finishDeadline !== null) $("feed").textContent = `완주 제한 ${Math.max(0, Math.ceil(s.finishDeadline - s.time))}초`;
  // warnings
  const incoming = s.hazards.find((h) => (h.type === "missile" || h.type === "waterfly") && h.target === myId);
  $("warn").textContent = incoming ? (incoming.type === "missile" ? "⚠ 미사일 접근!" : "⚠ 물파리 접근!") : r.wrong ? "역주행!" : "";
  $("warn").className = incoming ? "danger" : r.wrong ? "wrong" : "";
  fx("boost", r.boost > 0);
  fx("trap", r.trap > 0);
  fx("ink", r.ink > 0);
  fx("shrink", r.shrink > 0);
  if (performance.now() > toastUntil) $("toast").textContent = "";
  if (performance.now() > bannerUntil) $("banner").textContent = "";
  if (engineOsc && engineGain && !muted) {
    engineOsc.frequency.setTargetAtTime(48 + Math.abs(r.speed) * 3.4 + (r.boost ? 30 : 0), audio.currentTime, 0.1);
    engineGain.gain.setTargetAtTime(r.finish !== null ? 0 : 0.014 + Math.abs(r.speed) * 0.001, audio.currentTime, 0.08);
  }
  if (s.phase === "results") results(s);
}
// events are processed every frame so item feedback is immediate
function events(s) {
  const r = s.racers.find((r) => r.id === myId);
  if (!r) return;
  for (const e of s.events || []) {
    if (e.id <= seq) continue;
    seq = e.id;
    if (e.type === "lightning") flash();
    if (e.player !== myId) continue;
    const it = ITEMS[e.item];
    switch (e.type) {
      case "pickup":
        if (e.gauge) toast(`🔥 드리프트 게이지 → 부스터!`, 1200);
        else {
          roulette = { slot: Math.max(0, r.items.length - 1), until: performance.now() + 520 };
          setTimeout(() => toast(`${it.icon} ${it.name} · ${it.tip}`, 1500), 520);
        }
        sound("pickup");
        break;
      case "use":
        toast(`${it.icon} ${it.name}!`, 900);
        sound("use");
        break;
      case "noitem": {
        const el = $("slot" + (e.slot || 0));
        el.classList.add("empty-press");
        setTimeout(() => el.classList.remove("empty-press"), 250);
        sound("noitem");
        break;
      }
      case "hit": {
        const msg = { spin: "바나나 스핀!", launch: "미사일 피격!", trap: "물방울에 갇힘! ←→ 연타로 탈출", shrink: "번개! 축소·감속", ink: "먹구름! 시야 가림" }[e.kind];
        toast(msg, 1400, "bad");
        sound(e.kind === "trap" ? "splash" : "explode");
        if (e.kind === "shrink") flash();
        break;
      }
      case "block":
        toast("🛡 실드 방어 성공!", 1100);
        break;
      case "escape":
        toast("탈출!", 700);
        sound("splash");
        break;
      case "instant":
        toast("순간 부스터!", 700, "blue");
        sound("instant");
        break;
      case "startboost":
        toast("출발 부스터!", 1100, "blue");
        sound("instant");
        break;
      case "pad":
        sound("pad");
        break;
      case "jump":
        sound("jump");
        break;
      case "land":
        sound("land");
        break;
      case "fall":
        toast("추락!", 1000, "bad");
        break;
      case "lap":
        banner(e.final ? "FINAL LAP!" : `LAP ${e.lap}`);
        break;
      case "finish":
        toast(`${r.rank}위 완주!`, 3500);
        sound("finish");
        break;
    }
  }
}
function flash() {
  document.body.classList.remove("fx-flash");
  void document.body.offsetWidth;
  document.body.classList.add("fx-flash");
  flashT = performance.now();
}
function results(s) {
  if (mode === "results") return;
  view("results");
  if (engineGain) engineGain.gain.value = 0;
  const r = s.racers.find((r) => r.id === myId);
  $("resultTitle").textContent = s.winner === myId ? "VICTORY!" : r?.finish !== null ? `${r?.rank}위 FINISH` : "TIME OUT";
  $("resultList").replaceChildren();
  for (const p of [...s.racers].sort((a, b) => a.rank - b.rank)) {
    const row = document.createElement("div");
    row.className = "result-row" + (p.id === myId ? " me" : "");
    const rank = document.createElement("strong");
    rank.textContent = p.rank;
    const dot = document.createElement("i");
    dot.style.background = hex(p.color);
    const name = document.createElement("span");
    name.textContent = p.name + (p.ai ? " (AI)" : "");
    const tm = document.createElement("span");
    tm.textContent = time(p.finish);
    row.append(rank, dot, name, tm);
    $("resultList").append(row);
  }
}

// ------------------------------------------------------------------ loop
// one simulation / networking step (runs from rAF, or from a worker timer when the host's tab is hidden)
function simulate(dt) {
  if (mode !== "race" || !game) return;
  if (local && !p2p && confirmOpen()) return; // solo race pauses while a dialog is open
  readInput();
  if (local) {
    acc += dt;
    while (acc >= 1 / 60) {
      setInput(local, myId, input);
      step(local, 1 / 60);
      acc -= 1 / 60;
    }
    game = snapshot(local);
    if (isHost()) p2p.tick(game, dt);
  } else if (isGuest()) {
    const cmd = input.use + input.use2 + input.reset;
    p2p.input({ ...input }, dt, cmd !== simulate.lastCmd);
    simulate.lastCmd = cmd;
    if (sync) game = sync.frame(input, dt);
  } else if (net) {
    if (sync) game = sync.frame(input, dt);
    sendClock += dt;
    // send immediately when a command key was pressed, otherwise ~15 Hz
    const cmd = input.use + input.use2 + input.reset;
    if ((sendClock >= 0.065 || cmd !== simulate.lastCmd) && !inflight) {
      simulate.lastCmd = cmd;
      sendClock = 0;
      inflight = true;
      api("input", { ...auth(), input: { ...input } })
        .catch(() => {})
        .finally(() => (inflight = false));
    }
  }
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = clamp((now - last) / 1000, 0, 0.1);
  last = now;
  if (!visual) return;
  if (mode === "menu" || mode === "lobby") {
    if (preview) visual.render(snapshot(preview), "local", true);
    return;
  }
  if (!game) return;
  if (mode === "race") {
    simulate(dt);
    events(game);
    const me = game.racers.find((r) => r.id === myId);
    if (me) slots(me);
    hudClock += dt;
    if (hudClock > 0.066) {
      hudClock = 0;
      hud(game);
    }
  }
  visual.render(game, myId, false);
}
// browsers pause requestAnimationFrame in background tabs — the host keeps the race alive with a worker timer
try {
  const ticker = new Worker(URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 16)"], { type: "text/javascript" })));
  ticker.onmessage = () => {
    if (!document.hidden || !isHost() || mode !== "race") return;
    const now = performance.now();
    simulate(clamp((now - last) / 1000, 0, 0.1));
    last = now;
  };
} catch {}
// ---- installable web app (PWA)
let installEvt = null;
const standalone = matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone;
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("./sw.js").catch(() => {});
function installTip(text, canInstall) {
  if (standalone || localStorage.getItem("tk-install-x")) return;
  $("installText").textContent = text;
  $("installGo").classList.toggle("hidden", !canInstall);
  show("installTip", true);
}
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvt = e;
  show("installBtn", true);
  installTip("TURBO KART를 앱으로 설치하면 전체화면으로 바로 실행됩니다.", true);
});
async function doInstall() {
  show("installTip", false);
  if (!installEvt) return;
  installEvt.prompt();
  const r = await installEvt.userChoice.catch(() => null);
  if (r?.outcome === "accepted") show("installBtn", false);
  installEvt = null;
}
$("installBtn").onclick = doInstall;
$("installGo").onclick = doInstall;
$("installX").onclick = () => {
  show("installTip", false);
  localStorage.setItem("tk-install-x", "1");
};
addEventListener("appinstalled", () => {
  show("installBtn", false);
  show("installTip", false);
});
if (window.__inApp) installTip("인앱 브라우저입니다. ⋮ 또는 공유 메뉴에서 '다른 브라우저로 열기'를 눌러 주세요.", false);
else if (/iPhone|iPad|iPod/i.test(navigator.userAgent) && !standalone)
  setTimeout(() => installTip("앱으로 설치: Safari 아래 공유 버튼 → '홈 화면에 추가'", false), 2500);

async function setupOnline() {
  const room = (params.get("room") || "").toUpperCase();
  if (validCode(room)) $("roomcode").value = room;
  if (db) onlineMode = "p2p";
  else {
    try {
      const j = await (await fetch("api/health", { cache: "no-store" })).json();
      if (j.ok) onlineMode = "server";
    } catch {}
  }
  for (const id of ["create", "join", "roomcode"]) $(id).disabled = !onlineMode;
  if (!onlineMode) report("온라인 대전: public/firebase-config.js 에 Firebase 주소를 넣으면 켜집니다 (README 참고). 지금은 AI 레이스만 가능.");
  else if (room) report(`초대 코드 ${room} — 이름을 확인하고 '입장'을 누르세요.`);
}
// test hook: http://localhost:8787/?debug
if (new URLSearchParams(location.search).has("debug"))
  window.tk = {
    get local() { return local; },
    get game() { return game; },
    input,
    step,
  };
try {
  visual = await createVisual($("world"), $("quality").value);

  show("fallback", visual.kind !== "3D");
  menuMap(selected);
  $("boot").remove();
  setupOnline();
  requestAnimationFrame(loop);
} catch (e) {
  $("boot").textContent = "엔진 초기화 실패: " + e.message;
  console.error(e);
}
