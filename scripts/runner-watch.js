#!/usr/bin/env node
/**
 * 밤 점검이 실제로 돌았는지 감시 → 안 돌았으면 텔레그램 알림.
 * 맥(러너)이 꺼지거나 러너가 죽으면 맥에서는 알릴 수 없으므로 GitHub 서버에서 돈다(.github/workflows/runner-watch.yml).
 * 배경: 2026-12-22 러너가 꺼진 뒤 5일 넘게 점검·강습 알림이 모두 취소됐는데 아무 알림이 없었다.
 *
 * 환경변수: GITHUB_REPOSITORY, GITHUB_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, DRY_RUN=1(발송 없이 출력)
 */
import { pathToFileURL } from 'url';

const HOUR = 3600e3;
const KST = 9 * HOUR;
const GRACE = 1.5 * HOUR; // 밤 9시 점검이 끝날 여유

// 가장 최근의 '밤 9시(KST) 점검' 시각. 여유 시간이 안 지났으면 전날 것.
// GitHub 예약이 몇 시간 밀려도 판단이 흔들리지 않게 '마지막 실행 후 N시간'이 아니라 점검 회차로 본다.
export function lastSlot(now) {
  const k = new Date(now + KST);
  let slot = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 21) - KST;
  while (slot + GRACE > now) slot -= 24 * HOUR;
  return slot;
}

// runs: 최신순 [{status, conclusion, created_at, run_started_at, display_title}]
export function evaluate(runs, now) {
  const slot = lastSlot(now);
  const real = runs.filter(r => !/^테스트/.test(r.display_title || ''));
  const since = real.filter(r => Date.parse(r.created_at) >= slot - 10 * 60e3); // 예약이 몇 초 일찍 돌아도 같은 회차로
  if (since.some(r => r.conclusion === 'success')) return { ok: true };
  if (since.some(r => r.status === 'in_progress')) return { ok: true, running: true };
  const last = real.find(r => r.conclusion === 'success');
  const kind = since.some(r => r.conclusion === 'failure' || r.conclusion === 'timed_out') ? 'failed'
    : since.length ? 'runner-off' : 'not-triggered';
  return { ok: false, kind, lastAt: last ? Date.parse(last.created_at) : null };
}

const fmt = t => { const d = new Date(t + KST); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };

export function message(r, now, repo) {
  const why = {
    'runner-off': '실행은 예약됐지만 맥이 받지 않았어요. 맥이 꺼졌거나 러너가 멈춘 상태예요.',
    'not-triggered': '실행 신호가 오지 않았어요. 맥이 꺼졌거나 잠들어 있었을 수 있어요.',
    failed: '점검이 돌다가 실패했어요.',
  }[r.kind];
  const days = r.lastAt ? Math.floor((now - r.lastAt) / (24 * HOUR)) : null;
  return ['🔌 <b>수영장 밤 점검이 돌지 않았어요</b>', '', why,
    `마지막 정상 점검: ${r.lastAt ? `${fmt(r.lastAt)}${days ? ` (${days}일 전)` : ''}` : '기록 없음'}`,
    '그동안 새 공지·금곡 강습 알림이 오지 않을 수 있어요.', '',
    '맥을 켠 뒤 Claude에게 "러너 재시작해줘"라고 해주세요.',
    `<a href="https://github.com/${repo}/actions/workflows/update-schedule.yml">실행 기록 보기</a>`].join('\n');
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/update-schedule.yml/runs?per_page=60`, {
    headers: { Accept: 'application/vnd.github+json', ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {}) },
  });
  if (!res.ok) throw new Error(`실행 기록 조회 실패: HTTP ${res.status}`);
  const now = Date.now();
  const r = evaluate((await res.json()).workflow_runs, now);
  if (r.ok) { console.log(r.running ? '점검 진행 중' : `정상 — ${fmt(lastSlot(now))} 회차 점검 완료`); return; }
  const text = message(r, now, repo);
  if (process.env.DRY_RUN === '1') { console.log(text); return; }
  const t = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  const j = await t.json();
  if (!j.ok) throw new Error(`텔레그램 발송 실패: ${j.description}`);
  console.log(`알림 발송: ${r.kind}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e.message); process.exit(1); });
