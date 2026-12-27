/**
 * 급한 공지 가려내기 — 제목만 본다(AI 미사용).
 *
 * 급함 = 다음 정기 확인까지 기다리면 사이트가 틀릴 수 있는 글: 수영장 임시휴장·휴강·공사·재개·시간 변경, 이미 나온 시간표·휴장일 글의 수정.
 * 급하지 않음 = 매달 나오는 다음 달 시간표·휴장일 글, 강습 접수, 다른 시설(빙상장·볼링장 등) 글.
 * 제목에 티가 안 나는 변경은 못 잡는다 → 급하지 않은 글도 '안 읽음'으로 쌓아 두고 정기 확인일(20일·말일)에 묶어 안내한다.
 */
const POOL = /수영/;
const OTHER_FACILITY = /빙상|스케이트|볼링|골프|테니스|야구|탁구|배드민턴|스쿼시|라켓볼|농구|체육관|주경기장|헬스|필라테스|요가|순환\s*운동|주차|셔틀|도서관|공연/;
const ADMIN = /이용\s*방법|조례|홈페이지|추첨|강사|모집|접수|강습\s*프로그램/;
const CLOSED = /휴\s*[장관강]/;
const CHANGE = /임시|긴급|중단|중지|재개|공사|보수|고장|변경|단축|연장|조기/;
const HOURS = /일일\s*자유|휴\s*[장관]/;                                   // 시간표·휴장일을 담은 글
const MONTHLY = /\d{1,2}\s*월.*(일일\s*자유|휴장일|운영\s*프로그램|프로그램|시설\s*정비)/; // 매달 나오는 글
const REVISED = /수정|정정/;

export function isUrgent({ title = '', edited = false }) {
  if (OTHER_FACILITY.test(title) && !POOL.test(title)) return false;
  if (HOURS.test(title) && (edited || REVISED.test(title))) return true;
  if (ADMIN.test(title) && !POOL.test(title) && !/임시\s*휴/.test(title)) return false;
  if (MONTHLY.test(title) && !CHANGE.test(title)) return false;
  return CLOSED.test(title) || (CHANGE.test(title) && !ADMIN.test(title));
}

const DAY = 864e5;
const KST = 9 * 3600e3;
/**
 * 정기 확인 안내를 보낼 날인가 — 매월 20일과 말일(KST).
 * 그날 점검이 못 돌았으면(맥 꺼짐·자정 넘겨 실행) 다음 점검에서 보내도록, 직전 정상 점검 다음 날부터 오늘까지를 본다.
 */
export function regularCheckDue(prevRunAt, now = Date.now()) {
  const dayNo = t => Math.floor((t + KST) / DAY);
  const today = dayNo(now);
  const prev = prevRunAt ? dayNo(Date.parse(prevRunAt)) : NaN;
  const from = Number.isFinite(prev) ? Math.max(prev + 1, today - 31) : today;
  for (let d = from; d <= today; d++) {
    const date = new Date(d * DAY).getUTCDate();
    if (date === 20 || new Date((d + 1) * DAY).getUTCDate() === 1) return true;
  }
  return false;
}
