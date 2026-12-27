// 밤 점검 감시 판정 — 2026-12-22~27 러너 중단 때의 실제 상황을 재현. 실행: node scripts/test/runner-watch.test.js
import { evaluate, message } from '../runner-watch.js';
const k = s => Date.parse(`${s}:00+09:00`);
const run = (at, conclusion, status = 'completed', display_title = '수영장 시간표 점검') => ({ created_at: new Date(k(at)).toISOString(), conclusion, status, display_title });
const ok21 = run('2026-12-21T21:00', 'success');
const cases = [
  ['정상인 날 밤', [ok21], '2026-12-21T22:37', true],
  ['정상인 날 다음 아침', [ok21], '2026-12-22T08:37', true],
  ['감시가 다음 날 저녁까지 밀림', [ok21], '2026-12-22T21:30', true],
  ['러너 꺼짐(대기 중)', [run('2026-12-22T21:15', null, 'queued'), ok21], '2026-12-22T22:37', 'runner-off'],
  ['러너 꺼짐(취소됨)', [run('2026-12-22T21:15', 'cancelled'), ok21], '2026-12-23T22:00', 'runner-off'],
  ['맥이 신호도 못 보냄', [ok21], '2026-12-22T22:37', 'not-triggered'],
  ['점검 실패', [run('2026-12-22T21:00', 'failure'), ok21], '2026-12-22T22:37', 'failed'],
  ['아직 도는 중', [run('2026-12-22T21:00', null, 'in_progress'), ok21], '2026-12-22T22:37', true],
  ['테스트 실행은 점검으로 안 침', [run('2026-12-22T22:00', 'success', 'completed', '테스트 — 수영장 시간표 점검'), ok21], '2026-12-22T22:37', 'not-triggered'],
  ['늦게라도 성공하면 정상', [run('2026-12-22T21:15', 'success'), ok21], '2026-12-23T08:37', true],
];
let bad = 0;
for (const [name, runs, at, want] of cases) {
  const r = evaluate(runs, k(at)); const got = r.ok || r.kind;
  if (got !== want) { bad++; console.log(`❌ ${name}: ${got} (기대 ${want})`); }
}
const m = message(evaluate([run('2026-12-26T21:15', 'cancelled'), ok21], k('2026-12-27T08:37')), k('2026-12-27T08:37'), 'a/b');
if (!/12\/21 21:00 \(5일 전\)/.test(m)) { bad++; console.log('❌ 메시지\n' + m); }
console.log(bad ? `${bad}건 실패` : `전부 통과(${cases.length + 1}건)`);
process.exit(bad ? 1 : 0);
