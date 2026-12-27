/**
 * 금곡 강습 파서 회귀 테스트(오프라인). 2027년 1월 공지는 표가 이미지라 OCR이 '○'를 '•'로 읽고
 * 옆 단의 기구필라테스 시간을 섞어 놓아, 배드민턴을 0개로 셌다(2026-12-15~27).
 */
import { parseSwimCourses, parseBadminton } from '../lesson-parse.js';

const ocr = `• 배드민턴(기간수료제) 강습프로그램.....※ 추첨제 모집
기구필라테스 위탁강습프로그램
06:00~ 06:50
07:00~07:50
06:00~07:50
이종분
10:00~11:50
탁범기
06:00~07:50
이종분
10:00~11:50
탁구(기간수료제) 강습프로그램
16:00~ 17:50
19:00~20:50`;
const pdf = `○ 수영(진도수료제) 강습프로그램
06:00~06:50 상급5 고급7
○ 어린이수영(진도수료제) 강습프로그램
16:00~16:50 초급2
○ 배드민턴(기간수료제) 강습프로그램
배드민턴 (월,화,수,목) 06:00~07:50
○ 탁구(기간수료제) 강습프로그램
19:00~20:50`;
let fail = 0;
const check = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? '✅' : '❌'} ${label}${ok ? '' : ` 받음 ${JSON.stringify(got)} 기대 ${JSON.stringify(want)}`}`);
};
check('OCR 배드민턴', parseBadminton(ocr).map(x => x.time), ['06:00~07:50', '10:00~11:50']);
check('OCR 수영 없음', parseSwimCourses(ocr), []);
check('PDF 배드민턴', parseBadminton(pdf), [{ hour: 6, time: '06:00~07:50', days: '월,화,수,목' }]);
check('PDF 수영(어린이 제외)', parseSwimCourses(pdf).map(x => x.course), ['상급5', '고급7']);
console.log(fail ? `${fail}건 실패` : '전부 통과');
process.exit(fail ? 1 : 0);
