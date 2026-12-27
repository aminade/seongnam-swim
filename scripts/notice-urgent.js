/**
 * 급한 공지 가려내기 — 제목만 본다(AI 미사용).
 *
 * 급함 = 다음 정기 확인까지 기다리면 사이트가 틀릴 수 있는 글: 수영장 임시휴장·휴강·공사·재개·시간 변경, 이미 나온 시간표·휴장일 글의 수정.
 * 급하지 않음 = 매달 나오는 다음 달 시간표·휴장일 글, 강습 접수, 다른 시설(빙상장·볼링장 등) 글.
 * 제목에 티가 안 나는 변경은 못 잡는다 → 급하지 않은 글도 알림에서 빼지 않고 '확인할 새 공지'에 그대로 남긴다.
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
