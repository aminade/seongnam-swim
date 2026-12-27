#!/usr/bin/env node
/**
 * 점검 결과를 텔레그램으로 발송.
 * - /tmp/notice-check.json (공지 감시 + 공휴일 리마인더 + 말일 TO-DO)
 * - /tmp/schedule-changes.json (기존 program-guide 크롤 결과, 있으면 함께 요약)
 *
 * 알림 전용이다. 반영은 사람이 index.html(과 크롤러 기준값)을 직접 고친다(GitHub 이슈·/confirm 자동 반영은 2026-09 폐지).
 *
 * 환경변수: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (필수)
 */

import { readFileSync, existsSync } from 'fs';
import { regularCheckDue } from './notice-urgent.js';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const DRY_RUN = process.env.DRY_RUN === '1'; // 실제 발송 없이 메시지를 콘솔에 출력(테스트용)
if (!DRY_RUN && (!TOKEN || !CHAT_ID)) { console.error('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID 필요'); process.exit(1); }

const readJson = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf-8')) : null);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); // HTML escape
const b = s => `<b>${esc(s)}</b>`;
const i = s => `<i>${esc(s)}</i>`;

// 직전 실행에서 며칠이 비었는지. 맥(자기호스팅 러너)이 24시간 넘게 꺼져 있으면 GitHub이
// 대기 중인 실행을 취소해 그날 점검이 통째로 누락되므로, 복귀 후 첫 알림에서 알려준다.
function missedDays() {
  const prev = process.env.PREV_RUN_AT;
  if (!prev) return 0;
  const gapMs = Date.now() - new Date(prev).getTime();
  if (!Number.isFinite(gapMs) || gapMs <= 48 * 3600 * 1000) return 0;
  return Math.floor(gapMs / (24 * 3600 * 1000));
}

function buildMessage() {
  const nc = readJson('/tmp/notice-check.json');
  const sc = readJson('/tmp/schedule-changes.json');
  const L = [];
  const label = nc?.target?.label || '';
  const runLabel = nc?.target?.runLabel || label;
  L.push(`🏊 ${b(`성남 수영장 점검 — ${runLabel}`)}`);

  const missed = missedDays();
  if (missed) {
    L.push('');
    L.push(`⚠️ ${b(`마지막 점검 이후 ${missed}일`)} — 그 사이 올라온 공지를 놓쳤을 수 있습니다.`);
  }

  // ── 급한 공지 (수영장 임시휴장·변경 등, 제목 기준) — 읽음 처리될 때까지 매일 맨 위에 ──
  // 한 번만 알리면 묻힌다(2026-12: 탄천 50M 재개장 글이 12/18에 왔지만 12/27까지 미반영).
  const urgent = nc?.watch?.unread?.urgent || [];
  if (urgent.length) {
    L.push('');
    L.push(`🚨 ${b(`급한 공지 ${urgent.length}건 — 바로 확인`)}`);
    for (const u of urgent.slice(0, 10)) {
      const [, um, ud] = (u.date || '').match(/^\d{4}-(\d+)-(\d+)/) || [];
      const when = u.isNew ? ' 🆕' : (um ? i(` (${+um}/${+ud} 글, 아직 안 읽음)`) : '');
      L.push(`• ${b(u.poolName)} 「${esc(u.title)}」${u.edited ? i(' (수정됨)') : ''}${when} — <a href="${esc(u.url)}">공지 보기</a>`);
    }
    if (urgent.length > 10) L.push(i(`외 ${urgent.length - 10}건`));
    L.push(i('Claude에게 "공지 읽어줘"라고 하면 사이트에 반영해요(그 전까지 매일 다시 알림).'));
  }

  // ── 프로그램 시간표 변경(기존 크롤) ──
  const changed = sc?.changed || [];
  const youthChanged = sc?.youthChanged || [];
  if (changed.length || youthChanged.length) {
    L.push('');
    L.push(`⚠️ ${b('시간표 변경 감지')}`);
    for (const r of [...changed, ...youthChanged]) {
      L.push(`• ${b(r.pool)} — <a href="${esc(r.url)}">공식 페이지</a>`);
      for (const c of r.changes) L.push(`   ↳ ${esc(c.desc)}`);
    }
    L.push(i('맞으면 알려주세요. 사이트와 크롤러 기준값에 반영합니다(반영 전까지 매일 다시 알림).'));
  }

  // ── 공지 감시 (모든 게시판 새 글·수정 글 → 로컬 추출 → AI 해석 → 사이트 대조) ──
  const w = nc?.watch || { fresh: [], pending: [], needsImpl: [], manual: [], errors: [] };
  const link = (e) => `<a href="${esc(e.url)}">공지 보기</a>`;
  const head = (e) => `• ${b(e.poolName)} 「${esc(e.title)}」${e.edited ? i(' (수정됨)') : ''} — ${link(e)}`;
  if (w.fresh.length) {
    L.push('');
    L.push(`📢 ${b('새 공지 — 사이트 반영 필요')}`);
    for (const f of w.fresh) {
      L.push(head(f));
      for (const it of f.items) L.push(`   ↳ ${esc(it.text)}`);
    }
    L.push(i('맞으면 알려주세요. 사이트에 반영합니다.'));
  }
  if (w.needsImpl.length) {
    L.push('');
    L.push(`🛠 ${b('새 구현 필요 — 지금 사이트 구조로 표현 못 함')}`);
    for (const n of w.needsImpl) { L.push(head(n)); L.push(`   ↳ ${esc(n.description)}`); }
  }
  if (w.pending.length) {
    L.push('');
    L.push(`⏳ ${b('이전에 알린 공지 — 아직 사이트 미반영')}`);
    for (const f of w.pending) { L.push(head(f)); for (const it of f.items) L.push(`   ↳ ${esc(it.text)}`); }
  }
  // ── 무료 모드(AI 미사용·키 문제·크레딧 소진) ──
  // 해석은 못 해도 "운영 관련 새 글"까지는 로컬에서 걸러냈으므로 링크로 안내한다.
  // 같은 글은 한 번만 안내한다(상태에 기록). 크레딧이 채워지면 다음 점검부터 자동으로 해석 모드로 복귀.
  const urgentUrls = new Set(urgent.map(u => u.url));
  const selfCheck = w.manual.filter(m => m.selfCheck && !urgentUrls.has(m.url));
  const manual = w.manual.filter(m => !m.selfCheck);
  if (w.aiBlockedKind === 'credit') {
    L.push('');
    L.push(`💳 ${b('API 크레딧이 떨어졌어요')} — 자동 해석이 멈추고 링크 안내로 전환했어요.`);
    L.push(`   ↳ <a href="https://console.anthropic.com/settings/billing">충전하기</a> · 충전하면 다음 점검부터 자동으로 되돌아와요`);
  } else if (w.aiBlocked) {
    L.push('');
    L.push(`🔑 ${b('AI 해석 불가')} — 링크 안내로 전환했어요.`);
    L.push(`   ↳ ${esc(String(w.aiBlocked).slice(0, 200))}`);
  }
  // 급하지 않은 새 글은 알리지 않는다(2026-12-27 사용자 요청: 한 달 30~45건은 너무 많다). 아래 정기 확인 안내로 묶는다.
  // AI를 켰다가 막힌 경우에만 링크 목록을 보여준다.
  if (w.aiBlocked && selfCheck.length) {
    L.push('');
    L.push(`📄 ${b(`확인할 새 공지 ${selfCheck.length}건`)}`);
    for (const m of selfCheck.slice(0, 12)) L.push(`• ${b(m.poolName)} 「${esc(m.title)}」 — ${link(m)}`);
    if (selfCheck.length > 12) L.push(i(`외 ${selfCheck.length - 12}건 (다음 점검에서 다시 알리지 않아요)`));
    L.push(i('휴장·운영 변경이 있으면 알려주세요. 사이트에 반영합니다.'));
  }
  // 정기 확인 안내(20일·말일). 다음 달 시간표가 대개 10~24일에 올라온다. 평소엔 건수도 보여주지 않는다.
  const regular = w.unread?.count > 0 && regularCheckDue(process.env.PREV_RUN_AT);
  if (regular) {
    L.push('');
    L.push(`📅 ${b('정기 공지 확인일')} — 다음 달 시간표를 확인할 때예요.`);
    L.push(`Claude에게 "공지 읽어줘"라고 해주세요. 모아 둔 글 ${w.unread.count}건은 Claude가 읽어요.`);
  }
  if (manual.length) {
    L.push('');
    L.push(`🔎 ${b('직접 확인 필요')}`);
    for (const m of manual) { L.push(head(m)); L.push(`   ↳ ${esc(m.reason)}`); }
  }

  // 잔액 미리 경고(추정치). 소진 시엔 위의 💳 안내가 대신 나간다.
  if (w.credit && w.aiBlockedKind !== 'credit' && w.credit.left <= 1) {
    L.push('');
    L.push(`⚠️ ${b('API 잔액 추정 $' + w.credit.left.toFixed(2))} — 곧 자동 해석이 멈춰요. `
      + `<a href="https://console.anthropic.com/settings/billing">충전하기</a>`);
    L.push(i(`충전액 $${w.credit.start} 기준 누적 사용 추정 $${w.credit.spent.toFixed(2)} · 정확한 금액은 콘솔 기준`));
  }
  if (w.error) { L.push(''); L.push(`⚠️ 공지 감시 오류: ${esc(w.error)}`); }
  if (w.deferred) L.push(i(`(AI 해석 상한에 걸려 ${w.deferred}건은 다음 점검에서 읽습니다)`));

  const isMonthly = !!nc?.target?.isFirstOfMonth;
  const hi = nc?.holidayInfo;

  // ── 이 달 공휴일 리마인더 (월초 다이제스트에만) ──
  if (isMonthly && hi?.official?.length) {
    L.push('');
    L.push(`📅 ${b(`${label} 공휴일 — 확인 필요`)}`);
    for (const h of hi.official) L.push(`• ${esc(h.date.slice(5))} ${esc(h.name)}`);
  }
  // ── 우리 데이터 누락 공휴일 (오류 알림 — 항상) ──
  if (hi?.missing?.length) {
    L.push('');
    L.push(`🚨 ${b('우리 데이터에 빠진 공휴일')}`);
    for (const h of hi.missing) L.push(`• ${esc(h.date)} ${esc(h.name)} ← HOLIDAYS 추가 필요`);
  }
  // ── 공휴일이 아닌데 우리 데이터에 있는 날 (오류 알림 — 항상. 평일이 휴일 시간표로 나옴) ──
  if (hi?.extra?.length) {
    L.push('');
    L.push(`🚨 ${b('공휴일이 아닌데 우리 데이터에 있는 날')}`);
    for (const d of hi.extra) L.push(`• ${esc(d)} ← HOLIDAYS에서 제거 검토`);
  }

  // 크롤 실패: 같은 수영장이 시간표·공지 두 단계에서 모두 실패할 수 있으므로 이름으로 묶어
  // 한 번만 출력하고, 어느 단계가 깨졌는지 라벨로 밝힌다.
  const failStages = new Map(); // pool → Set<'시간표'|'공지'>
  const addFails = (rows, stage) => {
    for (const r of rows || []) {
      if (!failStages.has(r.pool)) failStages.set(r.pool, new Set());
      failStages.get(r.pool).add(stage);
    }
  };
  addFails(sc?.errors, '시간표');
  addFails(sc?.youthErrors, '시간표');
  addFails(w.errors, '공지');
  const errs = [...failStages].map(([pool, stages]) => `${pool}(${[...stages].join('·')})`);

  const anyAlert = !!(urgent.length || changed.length || youthChanged.length || w.fresh.length || w.pending.length || w.needsImpl.length || manual.length || (w.aiBlocked && selfCheck.length) || regular || w.error || hi?.missing?.length || hi?.extra?.length || errs.length || missed);

  // ── 이상 없음 (월초 다이제스트에서만 표기; 알림만 모드에선 애초에 발송 안 함) ──
  if (isMonthly && !anyAlert) { L.push(''); L.push('✅ 시간표·공지 이상 없음'); }

  if (errs.length) { L.push(''); L.push(`⚠️ 크롤 실패: ${esc(errs.join(', '))}`); }
  if (hi?.error) { L.push(''); L.push(`⚠️ 공휴일 조회 실패: ${esc(String(hi.error).slice(0, 200))}`); }

  return { lines: L, anyAlert, isMonthly };
}

// 매월 말일 배치가 만든 다음 달 1일 TO-DO(수영장 영업 변경사항 + 이전 달 SEO 성과 기록).
// 평소 점검 다이제스트와 성격이 달라 별도 메시지로 보낸다. 말일이 아니면 nc.monthlyTodo=null.
function buildTodoLines() {
  const nc = readJson('/tmp/notice-check.json');
  const t = nc?.monthlyTodo;
  if (!t) return null;

  const fmtDates = (disc, eff) => {
    if (disc && eff && disc !== eff) return ` (발견 ${esc(disc)} · 적용 ${esc(eff)})`;
    const only = eff || disc;
    return only ? ` (${esc(only)})` : '';
  };

  const L = [];
  L.push(`✅ ${b(`${t.comingLabel} TO-DO`)}`);
  L.push('수영장 영업 변경사항');
  if (t.changes?.length) {
    for (const c of t.changes) L.push(`• ${esc(c.text)}${fmtDates(c.disc, c.eff)}`);
  } else if (t.error && t.error !== 'CSV 미설정') {
    L.push(i(`변경사항 목록을 불러오지 못했습니다 (${t.error})`));
  } else if (t.error === 'CSV 미설정') {
    L.push(i('변경사항 시트(웹 게시 CSV) 아직 미연동 — 설정 후 자동 표기됩니다'));
  } else {
    L.push('• 변경사항 없음');
  }
  L.push('');
  L.push(`${t.seoMonthLabel} SEO 성과 기록`);
  if (t.seoDocUrl) L.push(esc(t.seoDocUrl));
  return L;
}

async function send(text, replyMarkup) {
  if (DRY_RUN) { console.log('\n──────── DRY_RUN 메시지 ────────\n' + text + '\n────────────────────────────'); return { ok: true }; }
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: CHAT_ID, text, parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  });
  const j = await res.json();
  if (!j.ok) throw new Error(`Telegram 발송 실패: ${JSON.stringify(j)}`);
  return j;
}

async function main() {
  const { lines, anyAlert, isMonthly } = buildMessage();

  // 매월 말일: 다음 달 1일 TO-DO는 별도 메시지로 항상 발송(점검 다이제스트 발송 여부와 무관).
  const todoLines = buildTodoLines();

  // 알림만 모드: 월초(1일) 다이제스트가 아니고 알릴 것도 없으면 점검 메시지는 생략(매일 실행 스팸 방지).
  // 단, 말일 TO-DO가 있으면 그것만은 보내야 하므로 조기 return 하지 않는다.
  if (!isMonthly && !anyAlert && !todoLines) { console.log('알림 없음(비월초) — 발송 건너뜀'); return; }

  // 점검 다이제스트: 월초(1일)거나 알릴 것이 있을 때만. (말일에 이것 없이 TO-DO만 갈 수 있음)
  if (isMonthly || anyAlert) {
    await send(lines.join('\n'));
    console.log('텔레그램 발송 완료(점검)');
  }

  // 말일 TO-DO: 별도 메시지
  if (todoLines) {
    await send(todoLines.join('\n'));
    console.log('텔레그램 발송 완료(TO-DO)');
  }
}

main().catch(e => { console.error(e); process.exit(1); });
