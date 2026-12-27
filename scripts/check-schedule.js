#!/usr/bin/env node
/**
 * 성남 수영장 시간표 크롤러
 * - 성남도시개발공사 6곳: 자유수영 섹션 파싱 → 변경 시 changed
 * - 청소년청년재단 유스센터 3곳 + 수정유스 공지: 변경 시 youthChanged
 * - 분당올림픽(한국체육산업개발): 일일입장안내 페이지의 수영 표 → 변경 시 youthChanged에 함께 보고
 * 변경 감지 시 exit 2 + JSON 출력. 텔레그램 알림 전용 — 반영은 사람이 index.html과 아래 KNOWN*을 함께 고친다.
 * (슬롯은 평일·주말 구분 없이 한 목록으로 뽑히므로 자동 반영이 불가능하다. 예전 /confirm 자동 반영은 폐지)
 */

import { writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __dir = dirname(fileURLToPath(import.meta.url));

const KNOWN = {
  tanchen:    { closedWeeks:[1,3], weekdaySlots:['06:00~07:50','12:00~13:50','15:00~16:50','19:00~20:50'], satSlots:['07:00~08:50','10:00~11:50','13:00~14:50','16:00~17:50'], sunSlots:['09:00~10:50','13:00~14:50','16:00~17:50'], adultPrice:3600 },
  seongnam:   { closedWeeks:[2,4], weekdaySlots:['06:00~07:50','09:00~10:50','12:00~13:50','19:00~20:50'], satSlots:['09:00~10:50','13:00~14:50','16:00~17:50'], sunSlots:['09:00~10:50','13:00~14:50','16:00~17:50'], adultPrice:3600 },
  hwangse:    { closedWeeks:[1,3], weekdaySlots:['06:00~06:50','07:00~07:50','10:00~10:50','11:00~11:50','16:00~16:50','17:00~17:50','19:00~19:50','20:00~20:50'], satSlots:['10:00~11:50','13:00~14:50','16:00~17:50'], sunSlots:['10:00~11:50','13:00~14:50','16:00~17:50'], adultPrice:3000 },
  pangyo:     { closedWeeks:[2,4], weekdaySlots:['12:00~12:50'], satSlots:['09:00~10:50','13:00~14:50','16:00~17:50'], sunSlots:['09:00~10:50','13:00~14:50','16:00~17:50'], adultPrice:3000 },
  pyengsaeng: { closedWeeks:[2,4], weekdaySlots:['16:00~17:50'], satSlots:['10:00~11:50','13:00~14:50','16:00~17:50'], sunSlots:['10:00~11:50','13:00~14:50','16:00~17:50'], adultPrice:3600 },
  geumgok:    { closedWeeks:[2,4], weekdaySlots:['06:00~06:50','07:00~07:50','09:00~09:50','10:00~10:50','11:00~11:50','19:00~19:50','20:00~20:50'], satSlots:['10:00~11:50','13:00~14:50','16:00~17:50'], sunSlots:['10:00~11:50','13:00~14:50','16:00~17:50'], adultPrice:3000 },
};

const POOLS_META = [
  { id:'tanchen',    name:'탄천종합운동장',       url:'https://spo.isdc.co.kr/tan_programGuide.do' },
  { id:'seongnam',   name:'성남종합운동장',       url:'https://spo.isdc.co.kr/sns_programGuide.do' },
  { id:'hwangse',    name:'황새울국민체육센터',   url:'https://spo.isdc.co.kr/programGuide.do' },
  { id:'pangyo',     name:'판교스포츠센터',       url:'https://spo.isdc.co.kr/pgs_dailyFreeGuide.do' },
  { id:'pyengsaeng', name:'평생스포츠센터',       url:'https://spo.isdc.co.kr/spo_programGuide.do' },
  { id:'geumgok',    name:'금곡공원국민체육센터', url:'https://spo.isdc.co.kr/ggp_programGuide.do' },
];

// ── 성남시청소년청년재단 유스센터 (구조가 달라 별도 파서) ──
const YOUTH_META = [
  { id:'yc_yatap',   name:'야탑유스센터', url:'https://www.snyouth.or.kr/fmcs/158' },
  { id:'yc_jungwon', name:'중원유스센터', url:'https://www.snyouth.or.kr/fmcs/57'  },
  { id:'yc_pangyo',  name:'판교유스센터', url:'https://www.snyouth.or.kr/fmcs/133' },
];

// 수정유스센터: 신축 건물 시범운영 중(2026-07-25~별도 공지시까지). 정식 운영시간안내
// 페이지(fmcs/32)보다 공지가 먼저 바뀌므로 공지를 근거로 삼는다.
// 대신 공지사항 게시판(fmcs/22)을 감시 → 수영 관련 공지가 바뀌면(일정 변경/종료 등) 수동 검토.
// 정식 페이지에도 시간표가 실렸다(2026-12 확인) → knownOfficialSlots와 달라지면 알림.
//
// 감시 방식: 예전엔 '게시판 맨 위 글'이 우리 근거 공지인지만 봤는데, 이 게시판은 수영장과
// 무관한 '수진동글'(청소년자유이용공간) 공지가 수시로 올라와 근거 공지를 아래로 밀어낸다.
// 그때마다 매일 밤 오탐이 났다(2026-09 관측). 그래서 순서가 아니라 내용을 본다:
//   ① 근거 공지가 아직 살아있고 제목이 그대로인가  ② 우리가 모르는 '수영' 공지가 새로 떴는가
const SUJEONG_NOTICE = {
  id: 'yc_sujeong',
  name: '수정유스센터',
  boardUrl: 'https://www.snyouth.or.kr/fmcs/22',
  officialUrl: 'https://www.snyouth.or.kr/fmcs/32',
  knownActionValue: 'd4937054bd65a6b27ca14684f7af1729',
  knownTitle: '2027년 1월 수영 프로그램 운영 안내(기초반 모집 포함)',
  // 정식 페이지(fmcs/32)에 실린 시간표(2026-12-27 확인: 12월 운영분). 페이지가 이와 달라지면 알린다.
  // 1월 시간표는 공지로 먼저 나와 index.html에 반영돼 있다 → 페이지가 1월분으로 바뀌면 여기만 맞추면 된다.
  knownOfficialSlots: ['10:00~10:50','11:00~11:50','12:00~12:50','09:00~10:30','11:00~12:30','13:30~15:00','15:30~17:00'],
  // 이미 확인을 마친 '수영' 포함 공지. 목록에 이 밖의 수영 공지가 뜨면 = 진짜 신호(종료·시간 변경 등).
  ackNotices: [
    '7328334a4cc9faa679e34190215a7e1a', // 시범운영(일일 자유수영) 일정 안내(2026-07)
    '811bd591d4aa7ae13504825f83f9412b', // 수정유스센터 수영장 운영 관련 안내(개장 예고, 2026-06)
    'a7480b97314a1c1d1d44a6d6cec97876', // 2026. 11월 수영 프로그램 운영
    '1a21b5db7819c36adb143937babc9628', // 2026년 11월 수영 기초반 추첨결과(운영 무관)
    '8efdac0865cda188d61e507e59587fb1', // 2026. 12월 수영 프로그램 운영
    'd4937054bd65a6b27ca14684f7af1729', // 2027년 1월 수영 프로그램 운영 안내 = 우리 사이트 근거
  ],
};

// index.html에 하드코딩된 값과 동일하게 유지 (변경 감지 기준: 전체 슬롯 집합 + 휴관주차)
const KNOWN_YOUTH = {
  yc_yatap:   { closedWeeks:[1,3], slots:['08:00~08:50','12:00~12:50','20:00~20:50','06:30~08:00','09:00~10:30','11:00~12:30','13:30~15:00','15:30~17:00','17:30~19:00'] },
  yc_jungwon: { closedWeeks:[2,4], slots:['08:00~08:50','12:00~12:50','15:00~15:50','20:00~20:50','06:30~08:00','09:00~10:30','11:00~12:30','13:30~15:00','15:30~17:00','17:30~19:00'] },
  yc_pangyo:  { closedWeeks:[1,3], slots:['08:00~08:50','14:00~14:50','06:30~08:00','09:00~10:30','11:00~12:30','13:30~15:00','15:30~17:00','18:00~19:30'] },
};

// ── 분당올림픽스포츠센터 (한국체육산업개발 — 공사 사이트와 마크업이 달라 별도 파서) ──
// 일일입장안내 페이지의 '수영' 표: 행 머리글(평일 / 토·일·공휴일) + 운영시간 칸.
const KSP_META = {
  id: 'bdolympic',
  name: '분당올림픽스포츠센터',
  url: 'https://www.ksponco.or.kr/sports/menu.es?mid=b10204000000',
};
const KNOWN_KSP = { closedWeeks:[2], weekdaySlots:['13:00~14:50','18:00~18:50'], weekendSlots:['09:00~12:50','14:00~17:50'], adultPrice:6000 };

function mins(t) { const [h,m] = t.split(':').map(Number); return h*60+m; }
function pad2(t) { const [h,m] = t.split(':'); return `${h.padStart(2,'0')}:${m}`; }

// 일시적 네트워크 실패로 오탐 이슈가 생기지 않도록 재시도 (기본 3회)
async function fetchText(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; schedule-checker/1.0)' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await new Promise(r => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw lastErr;
}

// HTML에서 일일자유이용 '수영' 표만 추출.
//
// 시설마다 표기가 제각각이라('자유수영' / '수영 일일자유이용' / '일일자유 수영') 문자열
// 매칭으로는 잡히지 않는다. 대신 6곳이 공통으로 쓰는 마크업 구조를 앵커로 삼는다:
//   <h3>일일자유이용(안내|프로그램)</h3> … <h5>…수영…</h5> <table>…</table> <h5>헬스…</h5>
// 다음 h5/h3에서 끊어 옆에 붙은 헬스·배드민턴·탁구 표가 섞이지 않게 한다.
// ('자유'만으로 매칭하면 강습표의 '자유형'(영법)에 걸리므로 쓸 수 없다.)
function extractFreeSwimSection(html) {
  const strip = s => s.replace(/<[^>]+>/g, ' ');
  const h3 = [...html.matchAll(/<h3[^>]*>([\s\S]{0,200}?)<\/h3>/gi)]
    .find(m => /일일\s*자유\s*이용/.test(strip(m[1])));
  if (h3) {
    const after = html.slice(h3.index + h3[0].length);
    const heads = [...after.matchAll(/<h([35])[^>]*>([\s\S]{0,200}?)<\/h\1>/gi)];
    const i = heads.findIndex(m => /수영/.test(strip(m[2])));
    // 수영 헤딩이 h5여야 한다. h3이면 이미 다른 구역으로 넘어간 것.
    if (i !== -1 && heads[i][1] === '5') {
      const start = heads[i].index + heads[i][0].length;
      return after.slice(start, heads[i + 1] ? heads[i + 1].index : start + 4000);
    }
  }
  return extractFreeSwimSectionLegacy(html);
}

// 구버전 폴백: "자유수영"이 포함된 <tr>부터 다음 프로그램 행 전까지.
// 위 구조가 깨졌을 때를 대비해 남겨둔다.
function extractFreeSwimSectionLegacy(html) {
  // 태그 제거 함수
  const stripTags = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  // 방법 1: 자유수영 행이 포함된 테이블 행 추출
  // <tr> 단위로 분리해서 자유수영이 있는 행과 그 다음 몇 개 행 추출
  const trMatches = [...html.matchAll(/<tr[\s\S]*?<\/tr>/gi)];
  let freeSwimRows = [];
  let inFreeSwim = false;

  for (let i = 0; i < trMatches.length; i++) {
    const row = trMatches[i][0];
    const text = stripTags(row);
    if (text.includes('자유수영')) {
      inFreeSwim = true;
    }
    if (inFreeSwim) {
      freeSwimRows.push(row);
      // 다음 프로그램 이름이 나오면 중단 (자유수영 이후 행 중 다른 프로그램명 포함 시)
      const STOP_WORDS = ['수중', '아쿠아', '강습', '수영교실', '배드민턴', '헬스', '헬스장', '피트니스', '요가', '필라테스', '탁구', '배구'];
      if (inFreeSwim && freeSwimRows.length > 1 && STOP_WORDS.some(w => text.includes(w))) {
        break;
      }
      if (freeSwimRows.length > 30) break; // 최대 30행
    }
  }

  if (freeSwimRows.length > 0) return freeSwimRows.join('\n');

  // 방법 2: 자유수영 키워드 주변 텍스트 (테이블 구조가 없을 때)
  const idx = html.indexOf('자유수영');
  if (idx === -1) return '';
  return html.slice(Math.max(0, idx - 200), idx + 2000);
}

// 자유수영 섹션에서 시간 슬롯만 추출.
// 실제 표기는 "1시간 기준"이 06:00~06:50(50분), "2시간 기준"이 06:00~07:50(110분)이다.
// 예전엔 60/120분만 통과시켜 6곳 전부 슬롯이 항상 빈 배열이었고, 그 탓에 슬롯 비교가
// 한 번도 동작하지 않았다. 유스센터 파서(parseYouthSlots)와 같은 범위 방식으로 맞춘다.
function parseSwimSlots(section) {
  const matches = [...section.matchAll(/(\d{2}:\d{2})\s*[~～]\s*(\d{2}:\d{2})/g)];
  const valid = [];
  for (const m of matches) {
    const dur = mins(m[2]) - mins(m[1]);
    if (dur >= 40 && dur <= 130) valid.push(`${m[1]}~${m[2]}`);
  }
  return [...new Set(valid)];
}

// 자유수영 요금: 2,000~6,000원 범위
function parseAdultPrice(section) {
  const stripped = section.replace(/<[^>]+>/g, ' ');
  // "일반"/"성인" 뒤에 나오는 금액. 표에 "일 반"처럼 공백이 낀 시설이 있어 \s*를 허용한다.
  const matches = [...stripped.matchAll(/(?:일\s*반|성\s*인)[^\d]{0,10}([\d,]+)\s*원/g)];
  for (const m of matches) {
    const price = parseInt(m[1].replace(/,/g, ''));
    if (price >= 2000 && price <= 6000) return price;
  }
  return null;
}

// 휴관 주차
function parseClosedWeeks(html) {
  const m = html.match(/매월\s*([1-5])\s*[·,]\s*([1-5])\s*번째\s*일요일/);
  if (m) return [parseInt(m[1]), parseInt(m[2])].sort((a,b)=>a-b);
  const m2 = html.match(/매월\s*([1-5])\s*번째\s*일요일/);
  if (m2) return [parseInt(m2[1])];
  return null;
}

async function crawlPool(pool) {
  try {
    const html = await fetchText(pool.url);
    const section = extractFreeSwimSection(html);

    return {
      slots: parseSwimSlots(section),
      closedWeeks: parseClosedWeeks(html),
      adultPrice: parseAdultPrice(section),
      sectionLength: section.length,
    };
  } catch (e) {
    return { error: e.message };
  }
}

function diff(id, crawled) {
  const known = KNOWN[id];
  const changes = [];

  if (crawled.closedWeeks) {
    const cur = JSON.stringify([...known.closedWeeks].sort());
    const got = JSON.stringify([...crawled.closedWeeks].sort());
    if (cur !== got) {
      changes.push({
        field: 'closedWeeks',
        old: known.closedWeeks,
        new: crawled.closedWeeks,
        desc: `휴관주차: 매월 ${known.closedWeeks.join('·')}번째 → ${crawled.closedWeeks.join('·')}번째 일요일`,
      });
    }
  }

  if (crawled.adultPrice && crawled.adultPrice !== known.adultPrice) {
    changes.push({
      field: 'adultPrice',
      old: known.adultPrice,
      new: crawled.adultPrice,
      desc: `요금: ${known.adultPrice.toLocaleString()}원 → ${crawled.adultPrice.toLocaleString()}원`,
    });
  }

  if (crawled.slots.length > 0) {
    const allKnown = [...known.weekdaySlots, ...known.satSlots, ...known.sunSlots];
    // 평일 슬롯 중 사라진 것
    const missing = known.weekdaySlots.filter(s => !crawled.slots.includes(s));
    // 아직 알려지지 않은 새 슬롯 (60/120분짜리)
    const added = crawled.slots.filter(s => !allKnown.includes(s));
    if (missing.length || added.length) {
      changes.push({
        field: 'weekdaySlots',
        old: known.weekdaySlots,
        new: crawled.slots.filter(s => {
          const dur = mins(s.split('~')[1]) - mins(s.split('~')[0]);
          return dur === 60 || dur === 120;
        }),
        missing,
        added,
        desc: [
          missing.length ? `사라진 슬롯: ${missing.join(', ')}` : '',
          added.length   ? `새 슬롯 감지: ${added.join(', ')}` : '',
        ].filter(Boolean).join(' / '),
      });
    }
  }

  return changes;
}

// ── 유스센터 파싱 ──────────────────────────────────────────────
// "수영장 일일이용" 섹션만 추출 (일반 운영시간 표·이용수칙 등은 제외)
function extractYouthSwimSection(html) {
  const startIdx = html.indexOf('수영장 일일이용');
  if (startIdx === -1) return '';
  // '시설 및 안내'·'대표전화'는 표 캡션으로 이른 위치에 등장해 오절단되므로 제외.
  // 슬롯 표 뒤에 안정적으로 오는 경계어만 사용 + 길이 상한(안전망).
  const rest = html.slice(startIdx, startIdx + 4000);
  const stopWords = ['이용수칙', '공지사항', '라이선스', '공공누리'];
  let end = rest.length;
  for (const w of stopWords) {
    const i = rest.indexOf(w, 10);
    if (i !== -1 && i < end) end = i;
  }
  return rest.slice(0, end);
}

// 자유수영 슬롯 추출 (평일 50분 / 주말 90분) — 부제 시간대 헤더(수백 분)는 제외
function parseYouthSlots(section) {
  const stripped = section.replace(/<[^>]+>/g, ' ');
  const matches = [...stripped.matchAll(/(\d{1,2}:\d{2})\s*[~～]\s*(\d{1,2}:\d{2})/g)];
  const valid = [];
  for (const m of matches) {
    const dur = mins(m[2]) - mins(m[1]);
    if (dur >= 40 && dur <= 120) valid.push(`${pad2(m[1])}~${pad2(m[2])}`);
  }
  return [...new Set(valid)];
}

// "매월 1, 3주 일요일"(숫자) 또는 "첫째주, 셋째주 … 일요일"(한글 서수) 모두 처리
function parseYouthClosedWeeks(html) {
  const text = html.replace(/<[^>]+>/g, ' ');
  // 숫자형
  const m = text.match(/매월\s*([1-5])\s*[,·]\s*([1-5])\s*주/);
  if (m) return [parseInt(m[1]), parseInt(m[2])].sort((a,b)=>a-b);
  // 한글 서수형 (휴관 안내 문장 범위 내에서만)
  const region = (text.match(/(?:휴관|매월)[\s\S]{0,60}?일요일/) || [])[0];
  if (region) {
    const ORD = { '첫째':1, '둘째':2, '셋째':3, '넷째':4, '다섯째':5 };
    const found = Object.entries(ORD).filter(([k]) => region.includes(k)).map(([,v]) => v);
    if (found.length) return [...new Set(found)].sort((a,b)=>a-b);
  }
  return null;
}

async function crawlYouthPool(pool) {
  try {
    const html = await fetchText(pool.url);
    const section = extractYouthSwimSection(html);
    return {
      slots: parseYouthSlots(section),
      closedWeeks: parseYouthClosedWeeks(html),
      sectionLength: section.length,
    };
  } catch (e) {
    return { error: e.message };
  }
}

function diffYouth(id, crawled) {
  const known = KNOWN_YOUTH[id];
  const changes = [];

  if (crawled.closedWeeks) {
    if (JSON.stringify(known.closedWeeks) !== JSON.stringify(crawled.closedWeeks)) {
      changes.push({
        field: 'closedWeeks',
        old: known.closedWeeks,
        new: crawled.closedWeeks,
        desc: `휴관주차: 매월 ${known.closedWeeks.join('·')}주 → ${crawled.closedWeeks.join('·')}주 일요일`,
      });
    }
  }

  // 페이지에서 슬롯을 하나라도 뽑았을 때만 비교 (파싱 실패 시 오탐 방지)
  if (crawled.slots.length > 0) {
    const missing = known.slots.filter(s => !crawled.slots.includes(s));
    const added   = crawled.slots.filter(s => !known.slots.includes(s));
    if (missing.length || added.length) {
      changes.push({
        field: 'slots',
        missing,
        added,
        desc: [
          missing.length ? `사라진 슬롯: ${missing.join(', ')}` : '',
          added.length   ? `새 슬롯 감지: ${added.join(', ')}` : '',
        ].filter(Boolean).join(' / '),
      });
    }
  }

  return changes;
}

// '수영' h4 제목부터 다음 h4(스케이트)까지가 수영 표. 행마다 <th scope="row">구분</th><td>시간<br/>시간</td>.
function parseKspSwim(html) {
  const start = html.search(/<h4[^>]*>\s*수영\s*<\/h4>/);
  if (start === -1) return null;
  const next = html.indexOf('<h4', start + 10);
  const section = html.slice(start, next === -1 ? start + 6000 : next);
  const slotsOf = cell => [...cell.replace(/<[^>]+>/g, ' ').matchAll(/(\d{1,2}:\d{2})\s*[~～]\s*(\d{1,2}:\d{2})/g)].map(m => `${pad2(m[1])}~${pad2(m[2])}`);
  const rows = [...section.matchAll(/<th[^>]*scope="row"[^>]*>([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>/g)];
  const weekday = rows.find(r => /평일/.test(r[1]));
  const weekend = rows.find(r => /토|공휴일/.test(r[1]));
  const price = (section.replace(/<[^>]+>/g, ' ').match(/만\s*19세\s*이상\s*([\d,]+)/) || [])[1];
  // 정기휴관: 페이지 머리 문구 "매월 두번째 일요일은 정기 휴관일" (한글 서수)
  const ORD = { '첫':1, '두':2, '둘':2, '세':3, '셋':3, '네':4, '넷':4, '다섯':5 };
  const w = (html.replace(/<[^>]+>/g, ' ').match(/매월\s*(첫|두|둘|세|셋|네|넷|다섯)\s*번?째\s*일요일[^.]{0,10}휴관/) || [])[1];
  return {
    weekdaySlots: weekday ? slotsOf(weekday[2]) : [],
    weekendSlots: weekend ? slotsOf(weekend[2]) : [],
    adultPrice: price ? +price.replace(/,/g, '') : null,
    closedWeeks: w ? [ORD[w]] : null,
    sectionLength: section.length,
  };
}

async function crawlKsp(meta) {
  try { return parseKspSwim(await fetchText(meta.url)) || { error: '수영 표를 찾지 못함 — 페이지 구조 변경 의심' }; }
  catch (e) { return { error: e.message }; }
}

function diffKsp(crawled) {
  const k = KNOWN_KSP;
  const changes = [];
  const cmp = (field, label, a, b) => {
    if (!b.length) return; // 못 뽑았으면 비교하지 않는다(오탐 방지) — 둘 다 못 뽑으면 아래에서 파싱 실패로 처리
    if (JSON.stringify(a) !== JSON.stringify(b)) changes.push({ field, old: a, new: b, desc: `${label}: ${a.join(', ')} → ${b.join(', ')}` });
  };
  cmp('weekdaySlots', '평일 시간', k.weekdaySlots, crawled.weekdaySlots);
  cmp('weekendSlots', '토·일·공휴일 시간', k.weekendSlots, crawled.weekendSlots);
  if (crawled.adultPrice && crawled.adultPrice !== k.adultPrice)
    changes.push({ field: 'adultPrice', old: k.adultPrice, new: crawled.adultPrice, desc: `성인 요금: ${k.adultPrice}원 → ${crawled.adultPrice}원` });
  if (crawled.closedWeeks && JSON.stringify(crawled.closedWeeks) !== JSON.stringify(k.closedWeeks))
    changes.push({ field: 'closedWeeks', old: k.closedWeeks, new: crawled.closedWeeks, desc: `정기휴관: 매월 ${k.closedWeeks.join('·')}번째 → ${crawled.closedWeeks.join('·')}번째 일요일` });
  return changes;
}

const noticeUrl = (cfg, actionValue) => `${cfg.boardUrl}?action=read&action-value=${actionValue}`;

const decodeEntities = s => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .trim();

// 게시판 1페이지(20건)의 글 목록 → [{actionValue, title}]
function extractNoticeList(html) {
  const re = /action-value=([a-f0-9]{32})"[^>]*>\s*(?:<span[^>]*>)?\s*([^<]{5,100})/g;
  return [...html.matchAll(re)].map(m => ({ actionValue: m[1], title: decodeEntities(m[2]) }));
}

// 근거 공지가 1페이지에서 안 보일 때, 삭제된 건지 뒤 페이지로 밀린 건지 상세 페이지로 판별한다.
// (목록 2페이지 `?page=2`는 세션 없이 받으면 표가 통째로 비어 와서 근거로 쓸 수 없다.)
async function knownNoticeStillPosted(cfg) {
  const html = await fetchText(noticeUrl(cfg, cfg.knownActionValue));
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).includes(cfg.knownTitle);
}

async function crawlSujeongNotice(cfg) {
  const [boardHtml, officialHtml] = await Promise.all([
    fetchText(cfg.boardUrl),
    fetchText(cfg.officialUrl),
  ]);
  const list = extractNoticeList(boardHtml);
  // 한 건도 못 뽑았으면 '이상 없음'이 아니라 파싱 실패다. 조용히 통과시키면 새 공지를 놓친다.
  if (list.length === 0) throw new Error('공지 목록 파싱 실패 — 게시판 구조 변경 의심');
  const known = list.find(n => n.actionValue === cfg.knownActionValue) || null;
  const knownPosted = known ? true : await knownNoticeStillPosted(cfg);
  const newSwimNotices = list.filter(n => /수영/.test(n.title) && !cfg.ackNotices.includes(n.actionValue));
  // 정식 페이지에 실제 시간표가 채워졌는지 = 기존 유스센터 파서 재사용 (있으면 정식 운영 전환 신호)
  const officialSlots = parseYouthSlots(extractYouthSwimSection(officialHtml));
  return { listed: list.length, known, knownPosted, newSwimNotices, officialSlots };
}

function diffSujeongNotice(cfg, crawled) {
  const changes = [];

  if (!crawled.knownPosted) {
    changes.push({
      field: 'notice',
      old: cfg.knownTitle,
      new: null,
      desc: `근거 공지가 사라졌거나 제목이 바뀜: "${cfg.knownTitle}" — 시범운영 종료·교체 가능성, 수동 확인 필요 ${noticeUrl(cfg, cfg.knownActionValue)}`,
    });
  } else if (crawled.known && crawled.known.title !== cfg.knownTitle) {
    changes.push({
      field: 'notice',
      old: cfg.knownTitle,
      new: crawled.known.title,
      desc: `근거 공지 제목 변경: "${cfg.knownTitle}" → "${crawled.known.title}" (수동 확인 필요) ${noticeUrl(cfg, cfg.knownActionValue)}`,
    });
  }

  for (const n of crawled.newSwimNotices) {
    changes.push({
      field: 'newNotice',
      new: n.title,
      desc: `새 수영 관련 공지: "${n.title}" — 일정 변경 여부 확인 후 ackNotices에 추가 ${noticeUrl(cfg, n.actionValue)}`,
    });
  }

  // 시간표를 못 뽑은 날(페이지 일시 오류)은 비교하지 않는다(오탐 방지)
  const key = a => [...a].sort().join(', ');
  if (crawled.officialSlots.length > 0 && key(crawled.officialSlots) !== key(cfg.knownOfficialSlots)) {
    changes.push({
      field: 'officialPage',
      old: cfg.knownOfficialSlots, new: crawled.officialSlots,
      desc: `정식 운영시간안내 페이지 시간표 변경: ${key(cfg.knownOfficialSlots)} → ${key(crawled.officialSlots)} — 사이트와 같은지 확인 ${cfg.officialUrl}`,
    });
  }

  return changes;
}

async function main() {
  const today = new Date().toLocaleDateString('ko-KR', {year:'numeric', month:'long', day:'numeric'});
  console.log(`\n=== 성남 수영장 시간표 점검 (${today}) ===\n`);

  const results = [];
  for (const pool of POOLS_META) {
    process.stdout.write(`${pool.name} 크롤링 중... `);
    const crawled = await crawlPool(pool);

    if (crawled.error) {
      console.log(`오류: ${crawled.error}`);
      results.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'error', error: crawled.error });
      continue;
    }

    // 슬롯을 하나도 못 뽑았으면 '이상 없음'이 아니라 파싱 실패다. 예전엔 이 경우가 조용히
    // "이상 없음 ✓"로 보고돼, 사이트 구조가 바뀌어도 아무도 눈치채지 못했다.
    if (crawled.slots.length === 0) {
      console.log(`(섹션 ${crawled.sectionLength}자) → ❌ 슬롯 파싱 실패`);
      results.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'error',
        error: `슬롯 파싱 실패(섹션 ${crawled.sectionLength}자) — 페이지 구조 변경 의심` });
      continue;
    }

    console.log(`(자유수영 섹션 ${crawled.sectionLength}자, 슬롯 ${crawled.slots.length}개)`);
    const changes = diff(pool.id, crawled);
    if (changes.length === 0) {
      console.log(`  → 이상 없음 ✓`);
      results.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'ok' });
    } else {
      console.log(`  → ⚠️ 변경 감지!`);
      changes.forEach(c => console.log(`     ${c.desc}`));
      results.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'changed', changes });
    }
  }

  const changed = results.filter(r => r.status === 'changed');
  const errors  = results.filter(r => r.status === 'error');

  // ── 유스센터 ──
  const youthResults = [];
  for (const pool of YOUTH_META) {
    process.stdout.write(`${pool.name} 크롤링 중... `);
    const crawled = await crawlYouthPool(pool);
    if (crawled.error) {
      console.log(`오류: ${crawled.error}`);
      youthResults.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'error', error: crawled.error });
      continue;
    }
    console.log(`(일일이용 섹션 ${crawled.sectionLength}자)`);
    const changes = diffYouth(pool.id, crawled);
    if (changes.length === 0) {
      console.log(`  → 이상 없음 ✓`);
      youthResults.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'ok' });
    } else {
      console.log(`  → ⚠️ 변경 감지! (수동 검토 필요)`);
      changes.forEach(c => console.log(`     ${c.desc}`));
      youthResults.push({ id: pool.id, pool: pool.name, url: pool.url, status: 'changed', changes });
    }
  }
  // 분당올림픽: 운영 주체가 달라 공사/유스 파서를 못 쓴다 — 결과는 '유스센터' 묶음에 함께 보고한다(텔레그램은 수영장 이름으로 표시).
  process.stdout.write(`${KSP_META.name} 크롤링 중... `);
  {
    const crawled = await crawlKsp(KSP_META);
    const base = { id: KSP_META.id, pool: KSP_META.name, url: KSP_META.url };
    if (crawled.error) {
      console.log(`오류: ${crawled.error}`);
      youthResults.push({ ...base, status: 'error', error: crawled.error });
    } else if (!crawled.weekdaySlots.length || !crawled.weekendSlots.length) {
      // 평일·주말 중 한쪽이라도 못 뽑으면 '이상 없음'이 아니라 파싱 실패
      console.log(`(수영 표 ${crawled.sectionLength}자) → ❌ 슬롯 파싱 실패`);
      youthResults.push({ ...base, status: 'error', error: `슬롯 파싱 실패(수영 표 ${crawled.sectionLength}자) — 페이지 구조 변경 의심` });
    } else {
      console.log(`(수영 표 ${crawled.sectionLength}자, 평일 ${crawled.weekdaySlots.length}·주말 ${crawled.weekendSlots.length}슬롯)`);
      const changes = diffKsp(crawled);
      if (changes.length === 0) {
        console.log(`  → 이상 없음 ✓`);
        youthResults.push({ ...base, status: 'ok' });
      } else {
        console.log(`  → ⚠️ 변경 감지! (수동 검토 필요)`);
        changes.forEach(c => console.log(`     ${c.desc}`));
        youthResults.push({ ...base, status: 'changed', changes });
      }
    }
  }
  // 수정유스센터: 시범운영 공지 감시 (정식 페이지 미반영 기간 한정)
  process.stdout.write(`${SUJEONG_NOTICE.name} 공지 확인 중... `);
  try {
    const crawled = await crawlSujeongNotice(SUJEONG_NOTICE);
    const changes = diffSujeongNotice(SUJEONG_NOTICE, crawled);
    if (changes.length === 0) {
      console.log(`  → 이상 없음 ✓`);
      youthResults.push({ id: SUJEONG_NOTICE.id, pool: SUJEONG_NOTICE.name, url: SUJEONG_NOTICE.boardUrl, status: 'ok' });
    } else {
      console.log(`  → ⚠️ 변경 감지! (수동 검토 필요)`);
      changes.forEach(c => console.log(`     ${c.desc}`));
      youthResults.push({ id: SUJEONG_NOTICE.id, pool: SUJEONG_NOTICE.name, url: SUJEONG_NOTICE.boardUrl, status: 'changed', changes });
    }
  } catch (e) {
    console.log(`오류: ${e.message}`);
    youthResults.push({ id: SUJEONG_NOTICE.id, pool: SUJEONG_NOTICE.name, url: SUJEONG_NOTICE.boardUrl, status: 'error', error: e.message });
  }

  const youthChanged = youthResults.filter(r => r.status === 'changed');
  const youthErrors  = youthResults.filter(r => r.status === 'error');

  const anyChanged = changed.length + youthChanged.length;
  const anyErrors  = errors.length + youthErrors.length;

  console.log('\n=== 요약 ===');
  if (anyChanged === 0 && anyErrors === 0) {
    console.log('모든 수영장 이상 없음 ✓');
  } else {
    if (changed.length)      console.log(`⚠️  공사 ${changed.length}곳 변경 감지`);
    if (youthChanged.length) console.log(`⚠️  유스센터 ${youthChanged.length}곳 변경 감지`);
    if (anyErrors)           console.log(`❌ ${anyErrors}곳 크롤링 실패`);
  }

  // GitHub Actions step summary
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rowOf = r =>
      `| [${r.pool}](${r.url}) | ${r.status==='ok'?'✅ 이상 없음':r.status==='changed'?'⚠️ 변경 감지':'❌ 오류'} | ${r.changes?.map(c=>c.desc).join('<br>') || r.error || '-'} |`;
    const publicRows = results.map(rowOf).join('\n');
    const youthRows  = youthResults.map(rowOf).join('\n');
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, [
      `## 성남 수영장 시간표 점검 — ${today}`,
      '',
      anyChanged ? `⚠️ **${anyChanged}곳 변경 감지** — 텔레그램 알림을 확인하세요` : '✅ **모든 수영장 이상 없음**',
      '',
      '### 성남도시개발공사',
      '| 수영장 | 상태 | 내용 |',
      '|--------|------|------|',
      publicRows,
      '',
      '### 유스센터',
      '| 수영장 | 상태 | 내용 |',
      '|--------|------|------|',
      youthRows,
    ].join('\n'));
  }

  // 변경 결과를 파일로 저장 (notify-telegram.js가 읽음)
  writeFileSync('/tmp/schedule-changes.json', JSON.stringify({ date: today, changed, errors, youthChanged, youthErrors }, null, 2));

  process.exit(anyChanged > 0 ? 2 : anyErrors > 0 ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
