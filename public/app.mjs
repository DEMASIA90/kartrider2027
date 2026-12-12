import { stageOrientation, localDelta } from "./view-config.mjs?v=0.15.0";
import { KartAudio } from "./audio.mjs?v=0.15.0";
import { KARTS, STAT_LABELS, getKart, safeKart } from "./karts.mjs?v=0.15.0";
import { MAPS, ITEMS, createRace, step, setInput, snapshot, makeTrack, clamp, remoteState, grantGauge, relayEvents } from "./core.mjs?v=0.15.0";
import { createVisual, drawMap, hex, setBoxLocations, roundedPath } from "./visual.mjs?v=0.15.0";
import { RTDB, P2PHost, P2PGuest, validCode } from "./p2p.mjs?v=0.15.0";
import { NetSync } from "./netsync.mjs?v=0.15.0";
import { FIREBASE, ICE_SERVERS } from "./firebase-config.js?v=0.15.0";
import { createAccount, POINTS, MIN_PLAYERS } from "./account.mjs?v=0.15.0";

const $ = (id) => document.getElementById(id),
  show = (id, v) => $(id).classList.toggle("hidden", !v);
// small line icons for the race buttons (drawn with the button's text colour)
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  toLandscape: svg('<rect x="2.5" y="9" width="15" height="10" rx="2"/><path d="M15.5 3.5a5 5 0 0 1 5 5"/><path d="M20.5 5.5v3h-3"/>'),
  toPortrait: svg('<rect x="4.5" y="5" width="10" height="16" rx="2"/><path d="M16 3.5a5 5 0 0 1 5 5"/><path d="M21 5.5v3h-3"/>'),
  reset: svg('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 3.5v5h5"/>'),
  soundOn: svg('<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18.3 6.3a8 8 0 0 1 0 11.4"/>'),
  soundOff: svg('<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/>'),
  close: svg('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>'),
};
$("resetKart").innerHTML = ICON.reset;
$("exit").innerHTML = ICON.close;
let selectedKart = "crest", draftKart = "crest";
let selected = "gangnam",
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
  lastCount = "",
  lastAudioCount = "",
  roulette = null,
  sync = null,
  flashT = 0;

// ------------------------------------------------------------------ input
// Physical key codes (e.code) so Korean IME / layouts don't matter.
const keys = new Set(),
  touch = new Set();
const input = { gas: 0, brake: 0, steer: 0, drift: false, use: 0, use2: 0, swap: 0, reset: 0, ib: 0 };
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
const commands = new Set(["use", "use2", "reset", "ib"]);
function activate(k) {
  if (!commands.has(k)) return;
  input[k]++;
  // instant local feedback (the result arrives with the next simulation step)
  if (k === "use") pulse($("slot0"));
  if (k === "use2") pulse($("slot1"));
  if (k === "ib") pulse($("ibBtn"));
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
  resetPad();
});
// accidental Ctrl+W during a race (cannot be blocked by pages) → ask before leaving
window.addEventListener("beforeunload", (e) => {
  if (mode === "race") {
    e.preventDefault();
    e.returnValue = "";
  }
});
for (const b of document.querySelectorAll("#touch button[data-key]")) {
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
// ---- phone pad: ◀ key on the left, ▶ key on the right.
// The longer a key is held, the harder the car turns (a quick tap = a small correction).
// Sliding the thumb a little on the key (≈ 1.5 mm) = DRIFT; slide back = drift ends.
const touchUI = matchMedia("(pointer: coarse)").matches;
const pad = { L: null, R: null }; // held key: { pid, t0, x0, y0, push }
const PUSH_ON = 16,
  PUSH_OFF = 9; // px
function padRefresh() {
  for (const [side, el] of [["L", $("keyL")], ["R", $("keyR")]]) {
    const k = pad[side];
    el.classList.toggle("active", !!k);
    el.classList.toggle("drift-mode", !!k?.push);
    if (!k) el.querySelector(".nub").style.transform = "";
  }
}
function resetPad() {
  pad.L = pad.R = null;
  padRefresh();
}
for (const [side, id] of [["L", "keyL"], ["R", "keyR"]]) {
  const el = $(id);
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    pad[side] = { pid: e.pointerId, t0: performance.now(), x0: e.clientX, y0: e.clientY, push: false };
    padRefresh();
  });
  el.addEventListener("pointermove", (e) => {
    const k = pad[side];
    if (!k || k.pid !== e.pointerId) return;
    const turn = Number(getComputedStyle(document.body).getPropertyValue("--stage-turn")) || 0;
    const { x: dx, y: dy } = localDelta(e.clientX - k.x0, e.clientY - k.y0, turn);
    const d = Math.hypot(dx, dy);
    const was = k.push;
    k.push = d > PUSH_ON ? true : d < PUSH_OFF ? false : k.push;
    // the arrow follows the thumb a little, so the slide is visible
    const m = Math.min(1, d / 22) * 12;
    el.querySelector(".nub").style.transform = d > 0.5 ? `translate(${(dx / d) * m}px, ${(dy / d) * m}px)` : "";
    if (was !== k.push) padRefresh();
  });
  const up = (e) => {
    if (pad[side] && e.pointerId !== undefined && pad[side].pid !== e.pointerId) return;
    pad[side] = null;
    padRefresh();
  };
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(ev, up);
}
// ---- accelerator / brake (phone): tap once to switch. Brake = keep braking until stopped; accel = keep accelerating.
let pedal = "gas";
function setPedal(p) {
  pedal = p;
  $("pedalGas").classList.toggle("on", p === "gas");
  $("pedalBrake").classList.toggle("on", p === "brake");
}
for (const [id, p] of [["pedalGas", "gas"], ["pedalBrake", "brake"]])
  $(id).addEventListener("pointerdown", (e) => {
    e.preventDefault();
    setPedal(p);
  });
function readInput() {
  const held = (k) => touch.has(k) || [...keys].some((c) => keyMap[c] === k);
  let steer = Number(held("left")) - Number(held("right")),
    drift = held("drift");
  if (touchUI) {
    const now = performance.now();
    for (const [side, sign] of [["L", 1], ["R", -1]]) {
      const k = pad[side];
      if (!k) continue;
      // tap → 22 % steering, full lock after ~0.4 s; a drift push turns fully right away
      const amt = k.push ? 1 : Math.min(1, 0.22 + (((now - k.t0) / 1000) / 0.4) * 0.78);
      steer += sign * amt;
      drift = drift || k.push;
    }
  }
  // phone: accelerator is on by default (switched on just before GO so the start booster fires by itself)
  const auto = touchUI && game && game.time > -0.28;
  const me = touchUI && pedal === "brake" ? game?.racers.find((r) => r.id === myId) : null;
  input.gas = held("gas") || (auto && pedal === "gas") ? 1 : 0;
  input.brake = held("brake") ? 1 : me && me.speed > 0.6 ? 0.55 : 0; // gentle, until the car has stopped
  input.steer = clamp(steer, -1, 1);
  input.drift = drift;
  return input;
}

// ------------------------------------------------------------------ menu
// Layout choice is local to each client; never affects race simulation.
const pref = { get(k){try{return localStorage.getItem(k)}catch{return null}}, set(k,v){try{localStorage.setItem(k,v)}catch{}} };
selectedKart = safeKart(pref.get('tk-kart'));
// Audio starts enabled, but Web Audio must be unlocked by an actual user gesture.
const readVolume = (k, fallback) => { const value=pref.get(k); return value===null||!Number.isFinite(Number(value))?fallback:clamp(Number(value),0,1); };
const audio = new KartAudio({enabled:pref.get('tk-audio-enabled')!=='0',music:readVolume('tk-music',.52),sfx:readVolume('tk-sfx',.8),onChange:updateAudioUI});
function updateAudioUI(){
  const on=audio.enabled;
  for(const id of ['sound','menuSound']){const b=$(id);if(id==='sound')b.innerHTML=on?ICON.soundOn:ICON.soundOff;else b.textContent=on?'소리 ON':'소리 OFF';b.setAttribute('aria-pressed',String(on));b.title=on?'전체 소리 끄기':'전체 소리 켜기';}
  $('audioState').textContent=!audio.Context?'이 브라우저는 오디오를 지원하지 않습니다.':!on?'음소거 중':audio.ready()?'사운드 활성화':'첫 터치로 소리 시작';
}
function toggleSound(){ audio.setEnabled(!audio.enabled);pref.set('tk-audio-enabled',audio.enabled?'1':'0');updateAudioUI(); }
for(const id of ['sound','menuSound'])$(id).onclick=toggleSound;
for(const [id,kind,key] of [['musicVolume','music','tk-music'],['sfxVolume','sfx','tk-sfx']]){
  const el=$(id);el.value=Math.round(audio[kind]*100);$(id+'Value').textContent=el.value+'%';
  el.addEventListener('input',()=>{audio.setVolume(kind,Number(el.value)/100);pref.set(key,String(audio[kind]));$(id+'Value').textContent=el.value+'%';});
}
// pointerup / touchend / click / keydown cover desktop, Safari and mobile browsers.
// Keep listeners: interrupted iOS contexts can be reactivated by the next gesture.
const unlockAudio=e=>{if(e.isTrusted&&audio.enabled&&!audio.ready())audio.unlock();};
for(const event of ['pointerup','touchend','click','keydown'])document.addEventListener(event,unlockAudio,{capture:true,passive:true});
document.addEventListener('click',e=>{if(mode!=='race'&&e.target.closest?.('button')&&!e.target.closest('#menuSound'))audio.effect('ui');});
document.addEventListener('visibilitychange',()=>audio.setHidden(document.hidden));
window.addEventListener('pagehide',()=>audio.setHidden(true));
window.addEventListener('pageshow',()=>audio.setHidden(document.hidden));
updateAudioUI();

let screenMode = 'landscape'; // Preferred RACE mode; races start in landscape (menu stays portrait).
function clearDrivingControls() {
  keys.clear(); touch.clear();
  resetPad();
  for (const button of document.querySelectorAll('#touch button')) button.classList.remove('active');
}
// PC (mouse + keyboard): the game uses the whole window; portrait/landscape switching is for phones and tablets
const desktop = matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(pointer: coarse)").matches;
document.documentElement.classList.toggle("desktop", desktop);
function applyOrientation() {
  const next = desktop ? "desktop" : stageOrientation(mode, screenMode);
  if (document.body.dataset.orientation !== next) clearDrivingControls();
  document.body.dataset.orientation = next;
  $('orientation').innerHTML = (screenMode === 'portrait' ? ICON.toLandscape : ICON.toPortrait) + `<span>주행 ${screenMode === 'portrait' ? '세로' : '가로'}</span>`;
  $('orientation').title = '메뉴는 항상 세로 · 레이스 화면 모드 선택';
  $('orientation').setAttribute('aria-pressed', String(screenMode === 'landscape'));
  $('raceOrientation').innerHTML = screenMode === 'portrait' ? ICON.toLandscape : ICON.toPortrait;
  $('raceOrientation').title = screenMode === 'portrait' ? '가로 화면 전환' : '세로 화면 전환';
}
function toggleOrientation() { screenMode = screenMode === 'portrait' ? 'landscape' : 'portrait'; applyOrientation(); }
$('orientation').onclick = toggleOrientation; $('raceOrientation').onclick = toggleOrientation; applyOrientation();
// OS rotation may change the viewport while a thumb is down. Clear stale inputs once.
const viewportOrientation = matchMedia('(orientation: portrait)');
if (viewportOrientation.addEventListener) viewportOrientation.addEventListener('change', clearDrivingControls);
else viewportOrientation.addListener?.(clearDrivingControls);
const kartCanvases = new Map();
function fallbackThumb(k,canvas) {
  const c=canvas.getContext('2d'); c.fillStyle='#142438';c.fillRect(0,0,320,180);
  c.save(); c.translate(160,90); c.rotate(-.37); c.fillStyle='#080f1b';
  for(const x of [-56,56])for(const y of [-45,45]){c.beginPath();roundedPath(c, x-16,y-21,32,42,10);c.fill();}
  c.fillStyle=hex(k.color); c.beginPath();roundedPath(c, -43,-76,86,152,['bubble','beetle','roadster'].includes(k.shape)?40:10);c.fill();
  c.fillStyle=hex(k.accent);c.fillRect(-7,-70,14,120);c.fillStyle='#17243b';c.beginPath();c.arc(0,10,24,0,Math.PI*2);c.fill(); c.restore();
}
for(const k of KARTS){
  const b=document.createElement('button');b.className='kart-card';b.type='button';b.dataset.kart=k.id;
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;fallbackThumb(k,canvas);kartCanvases.set(k.id,canvas);
  const text=document.createElement('span');text.innerHTML=`<b>${k.name}</b><small>${k.type}</small>`;b.append(canvas,text);b.onclick=()=>renderGarage(k.id);$('kartGrid').append(b);
}
function copyThumb(id,to){const from=kartCanvases.get(id);to.getContext('2d').drawImage(from,0,0,to.width,to.height);}
function refreshSelected(){const k=getKart(selectedKart);$('selectedKartName').textContent=k.name;copyThumb(k.id,$('selectedKartThumb'));}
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
      if (mode === "lobby" && isHost()) p2p.setMap(m.id); // host changes the room's map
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
  mode = next;
  applyOrientation();
  clearDrivingControls();
  audio.setScene(next, next === "race" ? game?.map : "gangnam");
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
let raceHumans = 1; // people (not AI) on the grid when the race started — decides whether points count
function begin(s, id, kind, source) {
  myId = id;
  raceHumans = s.racers.filter((r) => !r.ai).length;
  sync = null;
  game = s;
  seq = s.events?.length ? s.events.at(-1).id : 0;
  toastUntil = bannerUntil = 0;
  input.use = input.use2 = input.swap = input.reset = input.ib = 0;
  setPedal("gas");
  acc = 0;
  lastCount = lastAudioCount = "";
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
  const m = MAPS.find((x) => x.id === s.map);
  $("lobbyInfo").textContent = `${m?.name || ""} · ${s.laps} LAP · ${s.players.length}/${s.count}명`;
  if (s.map && s.map !== selected && visual) menuMap(s.map); // background follows the room's map
  const rows = [];
  for (const p of s.players) {
    const row = document.createElement("div");
    row.className = "player" + (p.id === myId ? " me" : "");
    const dot = document.createElement("i");
    dot.style.background = p.online ? "#dbff50" : "#ffb02e";
    const name = document.createElement("span");
    name.className = "pname";
    name.innerHTML = `<b></b><small></small>`;
    name.querySelector("b").textContent = p.name + (p.id === myId ? " (나)" : "");
    name.querySelector("small").textContent = getKart(p.kart).name;
    const info = document.createElement("span");
    info.className = "pinfo";
    if (p.id === s.host) info.textContent = "HOST";
    else if (!p.online) info.textContent = "연결 중…";
    else if (typeof p.rtt === "number") {
      info.textContent = `${p.rtt}ms`;
      info.classList.add(p.rtt < 80 ? "good" : p.rtt < 160 ? "ok" : "bad");
    } else info.textContent = "READY";
    row.append(dot, name, info);
    rows.push(row);
  }
  const bots = s.count - s.players.length;
  if (bots > 0) {
    const row = document.createElement("div");
    row.className = "player bots";
    row.innerHTML = `<i></i><span class="pname"><b>AI ${bots}명</b><small>빈 자리를 채웁니다</small></span><span class="pinfo">BOT</span>`;
    rows.push(row);
  }
  $("players").replaceChildren(...rows);
  const amHost = s.host === myId;
  $("startOnline").disabled = !amHost || s.running;
  $("startOnline").textContent = amHost ? "레이스 시작 ▶" : "방장이 시작할 때까지 대기";
  show("lobbyMap", amHost && onlineMode === "p2p");
  show("shareCode", onlineMode === "p2p" && !!navigator.share);
  $("copyCode").textContent = onlineMode === "p2p" ? "링크 복사" : "방 코드 복사";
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
          state: (gid, st, lag) => local && remoteState(local, gid, st, lag),
          gauge: (gid, n) => {
            for (let k = 0; k < n && local; k++) grantGauge(local, gid);
          },
          relay: (gid, list) => local && relayEvents(local, gid, list),
          left: (gid, name) => {
            const r = local?.racers.find((x) => x.id === gid);
            if (r) Object.assign(r, { ai: true, remote: false, net: null, dr: null }); // AI takes over the kart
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
              local = game = sync = null;
              view("lobby");
              if (cfg?.map) menuMap(cfg.map);
            }
            lobby({ code, host: hostId, ...cfg, players, running: false });
            lobbyStatus("연결됨 · 방장이 시작하면 레이스가 시작됩니다.");
          },
          start: (snap) => {
            if (p2p !== guest) return;
            begin(snap, guest.id, "p2p");
            // my kart is simulated on this device (owner mode); the host follows it
            sync = new NetSync(snap, guest.id, { rtt: () => guest.rtt(), events: guest.events, owner: true });
          },
          fx: (list) => {
            if (p2p === guest) for (const f of list) sync?.applyFx(f);
          },
          snap: (snap) => {
            if (p2p === guest) sync?.push(snap);
          },
          bye: (msg) => {
            if (p2p !== guest) return;
            if (mode === "results") {
              p2p = null; // keep showing the results
              $("resultNote").textContent = "방장이 방을 닫았습니다.";
              show("resultNote", true);
            }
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
    local = createRace(c.map, p2p.humans().map((h, i) => (i === 0 ? h : { ...h, remote: true })), c.count, c.laps, c.difficulty);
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
$("shareCode").onclick = async () => {
  try {
    await navigator.share({ title: "KartRider", text: `카트 한 판 하자! 방 번호 ${roomCode}`, url: shareLink(roomCode) });
  } catch {}
};
$("lobbyMap").onclick = () => show("mapPicker", true);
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
  if (!$("rankPicker").classList.contains("hidden")) return show("rankPicker", false);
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
// results: leave (host: closes the room) or play again
$("retry").onclick = leave;
$("rematch").onclick = () => {
  if (isHost()) {
    if (!p2p.rematch()) return leave();
    local = game = sync = null;
    view("lobby");
    p2p.emitLobby();
    lobbyStatus("같은 방에서 다음 판을 준비하세요. 친구들도 대기실로 돌아왔어요.");
    return;
  }
  if (!p2p && !net) $("solo").onclick(); // solo: same settings, new race
};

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
function sound(type, volume=1) { return audio.effect(type, volume); }
const ibBtn = $("ibBtn");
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
  $("padGauge").style.width = `${r.charge * 100}%`;
  const dmg = Math.round(r.damage || 0);
  $("dmgFill").style.width = `${(dmg / 99) * 100}%`;
  $("dmgText").textContent = dmg;
  $("damageBox").className = "damage" + (dmg >= 70 ? " bad" : dmg >= 35 ? " warn" : "");
  // BOOST button lights up during the 순간부스터 timing window right after a drift
  ibBtn.classList.toggle("ready", (r.ibWindow || 0) > 0);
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
  }
  if (cdText !== lastAudioCount && audio.ready()) {
    lastAudioCount = cdText;
    if (cdText === "GO!") sound("go");
    else if (/^\d$/.test(cdText)) sound("count");
  }
  if (s.winner && r.finish === null && s.finishDeadline !== null) $("feed").textContent = `완주 제한 ${Math.max(0, Math.ceil(s.finishDeadline - s.time))}초`;
  // warnings
  const incoming = s.hazards.find((h) => (h.type === "missile" || h.type === "waterfly") && h.target === myId);
  $("warn").textContent = incoming ? (incoming.type === "missile" ? "⚠ 미사일 접근!" : "⚠ 물파리 접근!") : r.wrong ? "역주행!" : "";
  $("warn").className = incoming ? "danger" : r.wrong ? "wrong" : "";
  fx("boost", r.boost > 0);
  fx("instant", r.boost > 0 && r.boostKind === "instant");
  fx("trap", r.trap > 0);
  fx("ink", r.ink > 0);
  fx("shrink", r.shrink > 0);
  if (performance.now() > toastUntil) $("toast").textContent = "";
  if (performance.now() > bannerUntil) $("banner").textContent = "";
  audio.setFinal(s.laps > 1 && s.time >= 0 && r.progress >= track.length * (s.laps - 1));
  audio.drive(r, {active:mode==='race',gas:input.gas,warning:!!incoming,paused:!!(local&&!p2p&&confirmOpen())});
  if (s.phase === "results") results(s);
}
// events are processed every frame so item feedback is immediate
function events(s) {
  const r = s.racers.find((r) => r.id === myId);
  if (!r) return;
  const fresh = [];
  for (const e of s.events || []) {
    if (e.id <= seq) continue;
    seq = e.id;
    if (e.relay && e.player === myId) continue; // already played from my own device
    fresh.push(e);
  }
  for (const e of [...fresh, ...(s.localEvents || [])]) {
    if (s.time - e.t > 1.2) continue; // no stale effects after a background/network catch-up
    if (e.type === "lightning") flash();
    if (e.player !== myId) {
      // Nearby opponents and track effects; remote effects are quieter than the player's own.
      const other=s.racers.find(p=>p.id===e.player), x=e.x??other?.x, z=e.z??other?.z;
      const distance=Number.isFinite(x)&&Number.isFinite(z)?Math.hypot(r.x-x,r.z-z):Infinity;
      const volume=.44*Math.max(0,1-distance/30);
      if(volume>.035){
        if(['wall','bump','boom','burst','boxbreak','pad','jump','land'].includes(e.type))sound(e.type==='boxbreak'?'pickup':e.type,volume);
        else if(e.type==='use'&&['missile','waterbomb','waterfly','boost','shield'].includes(e.item))sound(e.item,volume);
        else if(e.type==='hit')sound(e.kind==='trap'?'splash':e.kind==='spin'?'spin':'explode',volume);
      }
      continue;
    }
    const it = ITEMS[e.item];
    switch (e.type) {
      case "pickup":
        if (e.gauge) toast(`🔥 드리프트 게이지 → 부스터!`, 1200);
        else {
          roulette = { slot: Math.max(0, r.items.length - 1), until: performance.now() + 520 };
          setTimeout(() => toast(`${it.icon} ${it.name} · ${it.tip}`, 1500), 520);
        }
        sound(e.gauge ? "charge" : "pickup");
        break;
      case "use":
        toast(`${it.icon} ${it.name}!`, 900);
        sound(e.item);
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
        sound(({trap:"splash",spin:"spin",shrink:"lightning",ink:"cloud",launch:"explode"})[e.kind] || "explode");
        if (e.kind === "shrink") flash();
        break;
      }
      case "block":
        toast("🛡 실드 방어 성공!", 1100);
        sound("block");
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
        sound("startboost");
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
        sound("fall");
        break;
      case "lap":
        banner(e.final ? "FINAL LAP!" : `LAP ${e.lap}`);
        sound(e.final ? "final" : "lap");
        break;
      case "wall": case "bump": case "respawn": case "reset": case "cloudhit": case "boxbreak":
        sound(e.type === "cloudhit" ? "cloud" : e.type === "boxbreak" ? "pickup" : e.type);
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
  // what happens next: host → "한 판 더" (same room), guest → waits, solo → race again
  const host = isHost(),
    guest = isGuest(),
    solo = !p2p && !net;
  show("rematch", host || solo);
  $("rematch").textContent = host ? "한 판 더 ▶" : "다시 하기 ▶";
  $("retry").textContent = host ? "방 닫고 메뉴로" : guest ? "나가기" : "메뉴로 돌아가기";
  $("resultNote").textContent = host ? "같은 멤버로 바로 다음 판을 준비합니다. 대기실에서 맵을 바꿀 수 있어요." : guest ? "방장이 '한 판 더'를 누르면 자동으로 대기실로 이동합니다." : "";
  show("resultNote", host || guest);
  if (s.winner === myId) sound("victory");
  const r = s.racers.find((r) => r.id === myId);
  resultPoints(r);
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

// ------------------------------------------------------------------ account (optional Google sign-in) + points
const account = createAccount({ config: FIREBASE, dbURL: params.get("rtdb") || FIREBASE.databaseURL, store: pref, onChange: accountUI, getName: () => $("name").value.trim() || "RACER" });
function accountUI(a = account.state) {
  show("account", account.enabled);
  const on = !!a.user;
  $("account").classList.toggle("on", on);
  const p = a.profile;
  $("accBadge").textContent = on ? ($("name").value.trim() || "R").slice(0, 1).toUpperCase() : "G";
  $("accName").textContent = on ? `${p?.name || $("name").value.trim() || "RACER"} · ${p?.points || 0}점` : "점수 기록하기";
  $("accSub").textContent = a.error
    ? a.error
    : on
      ? `1등 ${p?.w1 || 0} · 2등 ${p?.w2 || 0} · 3등 ${p?.w3 || 0} · ${p?.games || 0}판`
      : `${MIN_PLAYERS}인 이상 · 1~3등 ${POINTS.join("·")}점`;
  $("accSub").classList.toggle("err", !!a.error);
  $("accLogin").textContent = a.busy ? "로그인 중…" : on ? "로그아웃" : "Google 로그인";
  $("accLogin").disabled = a.busy;
}
$("accLogin").onclick = async () => {
  if (account.state.user) {
    if (await askConfirm("로그아웃할까요? (점수는 계정에 그대로 남아요)", "로그아웃")) account.signOut();
    return;
  }
  if (window.__inApp) {
    account.state.error = "카카오톡 같은 앱 안 브라우저에서는 Google이 로그인을 막아요. '다른 브라우저로 열기' 후 로그인해 주세요.";
    return accountUI();
  }
  account.signIn();
};
async function openRanking() {
  show("rankPicker", true);
  const list = $("rankList");
  list.innerHTML = '<div class="rank-empty">불러오는 중…</div>';
  try {
    const rows = await account.leaderboard(30);
    list.replaceChildren();
    if (!rows.length) list.innerHTML = '<div class="rank-empty">아직 기록이 없어요. 친구와 한 판 해서 첫 점수를 올려 보세요!</div>';
    rows.forEach((p, i) => {
      const row = document.createElement("div");
      row.className = "rank-row" + (p.uid === account.state.user?.uid ? " me" : "");
      const rank = document.createElement("strong"),
        name = document.createElement("span"),
        sub = document.createElement("small"),
        pts = document.createElement("b");
      rank.textContent = i + 1;
      name.textContent = p.name;
      sub.textContent = `1등 ${p.w1} · ${p.games}판`;
      pts.textContent = `${p.points}점`;
      row.append(rank, name, sub, pts);
      list.append(row);
    });
  } catch (e) {
    console.warn("ranking:", e);
    list.innerHTML = /DB 40[13]/.test(e?.message)
      ? '<div class="rank-empty">랭킹을 볼 수 없어요. Firebase 콘솔의 DB 규칙을 v0.15용으로 바꿔 주세요.</div>'
      : '<div class="rank-empty">랭킹을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</div>';
  }
}
$("accRank").onclick = openRanking;
$("rankClose").onclick = () => show("rankPicker", false);
$("rankPicker").onclick = (e) => e.target === $("rankPicker") && show("rankPicker", false);
$("name").addEventListener("change", () => account.rename($("name").value.trim() || "RACER"));
accountUI();
// restore a previous sign-in right away; otherwise fetch the login module in the background so the
// Google popup can open straight from the tap (a slow import would make the browser block it)
if (account.enabled) {
  if (pref.get("tk-signed") === "1") account.load();
  else setTimeout(() => account.load(), 2500);
}
function resultPoints(r) {
  const el = $("resultPoints");
  const finished = r?.finish !== null && r?.finish !== undefined;
  const online = raceHumans >= MIN_PLAYERS;
  const pts = online && finished && r.rank <= POINTS.length ? POINTS[r.rank - 1] : 0;
  el.classList.toggle("gain", pts > 0);
  show("resultPoints", account.enabled);
  if (!account.enabled) return;
  const signed = !!account.state.user;
  if (!online) el.textContent = `점수는 ${MIN_PLAYERS}명 이상 함께한 판에서만 올라요 (AI 레이스 제외)`;
  else if (!pts) el.textContent = "3등 안에 들면 점수가 올라요!";
  else el.textContent = signed ? `+${pts}점 저장 중…` : `+${pts}점 — Google 로그인하면 기록돼요 (메뉴 위쪽)`;
  if (!online || !signed) return;
  account
    .award({ rank: r.rank, humans: raceHumans, finished, name: $("name").value.trim() || "RACER" })
    .then((res) => {
      if (!res) return;
      if (res.saved) el.textContent = pts ? `+${pts}점! 누적 ${res.total}점` : `기록 저장됨 · 누적 ${res.total}점 (3등 안에 들면 점수!)`;
      else if (res.failed) el.textContent = pts ? `+${pts}점 — 저장하지 못했어요 (네트워크/DB 규칙 확인)` : "기록을 저장하지 못했어요";
    });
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
    if (isHost()) {
      if (local.fxOut?.length) p2p.sendFx(local.fxOut.splice(0));
      p2p.tick(game, dt);
    }
  } else if (isGuest()) {
    const cmd = input.use + input.use2 + input.reset + input.ib;
    p2p.input({ ...input }, dt, cmd !== simulate.lastCmd);
    simulate.lastCmd = cmd;
    if (sync) {
      game = sync.frame(input, dt);
      p2p.sendState(sync.state(), dt);
      p2p.sendOut(sync.takeOutbound());
    }
  } else if (net) {
    if (sync) game = sync.frame(input, dt);
    sendClock += dt;
    // send immediately when a command key was pressed, otherwise ~15 Hz
    const cmd = input.use + input.use2 + input.reset + input.ib;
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
// ---- frame-rate watch: automatic graphics adjustment + small ping/FPS chip (online)
const perf = { fps: 60, t: 0, frames: 0, slow: 0, good: 0, chip: 0, hold: 0 };
function watchPerformance(dt) {
  perf.t += dt;
  perf.frames++;
  if (perf.t >= 1) {
    perf.fps = perf.frames / perf.t;
    perf.t = perf.frames = 0;
    if (mode === "race" && !document.hidden && game && game.time > 2 && performance.now() > perf.hold) {
      perf.slow = perf.fps < 42 ? perf.slow + 1 : 0;
      perf.good = perf.fps > 57 ? perf.good + 1 : 0;
      const levels = ["low", "medium", "high"],
        q = $("quality").value;
      if (perf.slow >= 3) {
        perf.slow = 0;
        perf.hold = performance.now() + 4000; // let the change settle before judging again
        if (q !== "low") {
          $("quality").value = levels[levels.indexOf(q) - 1];
          visual.setQuality($("quality").value);
          toast("화면이 끊겨 그래픽을 자동으로 낮췄어요", 1600);
        } else if ((visual.renderScale ?? 1) > 0.6) {
          visual.setRenderScale?.(visual.renderScale - 0.15);
          toast("화면이 끊겨 해상도를 자동으로 낮췄어요", 1600);
        }
      } else if (perf.good >= 10 && (visual.renderScale ?? 1) < 1) {
        perf.good = 0;
        visual.setRenderScale?.(visual.renderScale + 0.15); // recovered → sharpen again (quality level stays the player's choice)
      }
    }
  }
  if ((perf.chip += dt) >= 0.5) {
    perf.chip = 0;
    const chip = $("netChip");
    const online = mode === "race" && (isGuest() || isHost());
    chip.classList.toggle("hidden", !online);
    if (online) {
      const ms = isGuest() ? Math.round(p2p.rtt() * 1000) : null;
      chip.textContent = (ms === null ? "HOST" : `${ms}ms`) + ` · ${Math.round(perf.fps)}fps`;
      chip.className = "net-chip " + (ms === null || ms < 80 ? "good" : ms < 160 ? "ok" : "bad");
    }
  }
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = clamp((now - last) / 1000, 0, 0.1);
  last = now;
  if (!visual) return;
  watchPerformance(dt);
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
// Service worker is registered early by index.html, even if the game module cannot load.
function installTip(text, canInstall) {
  if (standalone || pref.get("tk-install-x")) return;
  $("installText").textContent = text;
  $("installGo").classList.toggle("hidden", !canInstall);
  show("installTip", true);
}
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvt = e;
  show("installBtn", true);
  installTip("KartRider를 앱으로 설치하면 전체화면으로 바로 실행됩니다.", true);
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
  pref.set("tk-install-x", "1");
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
    account,
    resultPoints,
    accountUI,
    get humans() { return raceHumans; },
    set humans(v) { raceHumans = v; },
  };
try {
  visual = await createVisual($("world"), $("quality").value);

  show("fallback", visual.kind !== "3D");
  menuMap(selected);
  $("boot").remove();
  setupOnline();
  requestAnimationFrame(loop);
} catch (e) {
  console.error(e);
  throw e; // The independent bootstrap displays a recovery action.
}
