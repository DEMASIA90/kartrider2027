// ─────────────────────────────────────────────────────────────────────────────
//  온라인 대전 설정 (서버 없이 P2P)
//  Firebase 콘솔 → Build → Realtime Database → 데이터베이스 만들기 후
//  화면 위쪽에 보이는 주소를 아래 databaseURL 에 붙여 넣으세요.
//  예) "https://turbo-kart-12345-default-rtdb.asia-southeast1.firebasedatabase.app"
//  비워 두면 온라인 버튼이 꺼지고 AI 레이스만 됩니다. (npm start 로컬 서버 실행 시에는 서버 방식 온라인 사용)
// ─────────────────────────────────────────────────────────────────────────────
export const FIREBASE = {
  databaseURL: "https://sadantcart-default-rtdb.asia-southeast1.firebasedatabase.app",
  // Google 로그인(선택)용. 웹 API 키는 비밀번호가 아니라 공개용 식별자예요 (https://kart-rider.web.app/__/firebase/init.json 과 같은 값).
  // 비워 두면 로그인 버튼이 숨겨지고 게임은 그대로 됩니다.
  apiKey: "AIzaSyDETJW3NV0UaMElUnC-qFDYf-A3aQaEB5U",
  authDomain: "sadantcart.firebaseapp.com",
  projectId: "sadantcart",
};

// P2P 연결용 STUN 서버(무료). 회사/학교망처럼 P2P가 막힌 곳까지 지원하려면 TURN 서버를 추가하세요.
// 예) { urls: "turn:turn.example.com:3478", username: "user", credential: "pass" }
export const ICE_SERVERS = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
