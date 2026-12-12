// KartRider accounts — optional Google sign-in (Firebase Auth) + points in the Realtime Database.
// Nothing here touches the race: playing without signing in works exactly as before.
//
// Points: only a top-3 finish in a race with 2+ people (AI don't count) → 1st 3 · 2nd 2 · 3rd 1.
// Stored per account at users/{uid}: { name, points, games, w1, w2, w3, updated }.
// The Google name / e-mail / photo are never stored or shown — the ranking shows the racer name only.

export const POINTS = [3, 2, 1];
export const MIN_PLAYERS = 2;

/** points for one race: 0 unless finished in the top 3 of a race with 2+ human players */
export function podiumPoints(rank, humans, finished) {
  if (!finished || humans < MIN_PLAYERS || !(rank >= 1 && rank <= POINTS.length)) return 0;
  return POINTS[rank - 1];
}

/** the next stored record after one race (pure; mirrors database.rules.json) */
export function nextRecord(old, name, rank, pts) {
  const o = old || { points: 0, games: 0, w1: 0, w2: 0, w3: 0 };
  return {
    name: String(name || "RACER").slice(0, 16),
    points: (o.points || 0) + pts,
    games: (o.games || 0) + 1,
    w1: (o.w1 || 0) + (pts && rank === 1 ? 1 : 0),
    w2: (o.w2 || 0) + (pts && rank === 2 ? 1 : 0),
    w3: (o.w3 || 0) + (pts && rank === 3 ? 1 : 0),
    updated: { ".sv": "timestamp" },
  };
}

const ERRORS = {
  "auth/unauthorized-domain": () =>
    `이 주소(${location.hostname})는 아직 로그인 허용 목록에 없어요. Firebase 콘솔 → Authentication → 설정 → 승인된 도메인에 추가해 주세요.`,
  "auth/operation-not-allowed": () => "Firebase 콘솔에서 Google 로그인이 아직 꺼져 있어요. Authentication → 로그인 방법 → Google을 사용 설정해 주세요.",
  "auth/configuration-not-found": () => "Firebase 콘솔에서 Authentication을 아직 시작하지 않았어요. Authentication → 시작하기 → Google 사용 설정.",
  "auth/network-request-failed": () => "네트워크 오류로 로그인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  "auth/web-storage-unsupported": () => "이 브라우저에서는 로그인을 저장할 수 없어요. 크롬/사파리에서 열어 주세요.",
  "auth/internal-error": () => "로그인 중 오류가 났어요. 크롬/사파리에서 다시 시도해 주세요.",
};
const QUIET = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"]);

export function createAccount({ config, dbURL, onChange = () => {}, store, getName = () => "RACER" }) {
  const enabled = !!(config?.apiKey && config?.authDomain && dbURL);
  let sdk = null,
    auth = null,
    loading = null;
  const st = { enabled, ready: false, user: null, profile: null, busy: false, error: "" };
  const emit = () => onChange({ ...st, uid: st.user?.uid || null });
  const url = (path, q = "") => `${dbURL.replace(/\/$/, "")}/${path}.json${q}`;

  async function token() {
    return st.user ? st.user.getIdToken() : null;
  }
  async function rest(method, path, body) {
    const t = await token();
    const res = await fetch(url(path, t ? `?auth=${encodeURIComponent(t)}` : ""), {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  }

  // a new account starts at 0 (the DB rules only accept a zero first record; updated = 0 lets the first race count at once)
  const fresh = (name) => ({ name: String(name || "RACER").slice(0, 16), points: 0, games: 0, w1: 0, w2: 0, w3: 0, updated: 0 });
  async function ensureProfile(name) {
    const uid = st.user.uid;
    return (await rest("GET", `users/${uid}`)) || (await rest("PUT", `users/${uid}`, fresh(name)));
  }
  async function loadProfile() {
    if (!st.user) return;
    try {
      st.profile = await ensureProfile(getName());
    } catch (e) {
      console.warn("profile:", e);
    }
    emit();
  }

  function load() {
    if (!enabled) return Promise.resolve(false);
    loading ||= (async () => {
      sdk = await import("./vendor/firebase-auth.mjs");
      const app = sdk.initializeApp({ apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId }, "kartrider");
      auth = sdk.getAuth(app);
      sdk.onAuthStateChanged(auth, (u) => {
        st.user = u;
        st.profile = null;
        st.ready = true;
        store?.set("tk-signed", u ? "1" : "0");
        emit();
        if (u) loadProfile();
      });
      try {
        await sdk.getRedirectResult(auth);
      } catch (e) {
        fail(e);
      }
      return true;
    })().catch((e) => {
      loading = null;
      console.warn("auth load:", e);
      st.error = "로그인 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.";
      emit();
      return false;
    });
    return loading;
  }

  function fail(e) {
    const code = e?.code || "";
    if (QUIET.has(code)) return;
    console.warn("sign-in:", e);
    st.error = (ERRORS[code] || (() => `로그인하지 못했어요 (${code || e?.message || "오류"}).`))();
    emit();
  }

  async function signIn() {
    if (!enabled) return;
    st.error = "";
    st.busy = true;
    emit();
    try {
      if (!(await load())) return;
      const provider = new sdk.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        await sdk.signInWithPopup(auth, provider);
      } catch (e) {
        // popups blocked (some phones / home-screen apps) → full-page redirect instead
        if (e?.code === "auth/popup-blocked" || e?.code === "auth/operation-not-supported-in-this-environment") await sdk.signInWithRedirect(auth, provider);
        else throw e;
      }
    } catch (e) {
      fail(e);
    } finally {
      st.busy = false;
      emit();
    }
  }

  async function signOut() {
    if (auth) await sdk.signOut(auth);
  }

  /** record one finished online race. Returns { pts, total } or null when not recorded. */
  async function award({ rank, humans, finished, name }) {
    const pts = podiumPoints(rank, humans, finished);
    if (!st.user || humans < MIN_PLAYERS) return { pts, saved: false };
    const uid = st.user.uid;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const old = await ensureProfile(name);
        const rec = nextRecord(old, name, rank, pts);
        st.profile = await rest("PUT", `users/${uid}`, rec);
        emit();
        return { pts, saved: true, total: st.profile.points };
      } catch (e) {
        console.warn("award:", e);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    return { pts, saved: false, failed: true };
  }

  /** keep the ranking name in step with the racer name */
  async function rename(name) {
    if (!st.user || !st.profile || st.profile.name === name) return;
    try {
      st.profile = { ...st.profile, ...(await rest("PATCH", `users/${st.user.uid}`, { name: String(name).slice(0, 16) })) };
      emit();
    } catch (e) {
      console.warn("rename:", e);
    }
  }

  /** top players by points (public, no sign-in needed) */
  async function leaderboard(n = 30) {
    const res = await fetch(url("users", `?orderBy=${encodeURIComponent('"points"')}&limitToLast=${n}`), { cache: "no-store" });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const data = (await res.json()) || {};
    return Object.entries(data)
      .map(([uid, v]) => ({ uid, name: v.name || "RACER", points: v.points || 0, games: v.games || 0, w1: v.w1 || 0, w2: v.w2 || 0, w3: v.w3 || 0 }))
      .filter((p) => p.points > 0 || p.games > 0)
      .sort((a, b) => b.points - a.points || b.w1 - a.w1 || a.games - b.games);
  }

  return { state: st, load, signIn, signOut, award, rename, leaderboard, get enabled() { return enabled; } };
}
