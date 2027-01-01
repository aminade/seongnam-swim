#!/bin/bash
# 맥에서 정해진 시각에 GitHub Actions 워크플로를 "즉시 실행"으로 트리거한다.
#
# GitHub 예약(cron) 실행은 공용 큐를 타서 4시간 넘게 밀린 적이 있다(2026-09: 21:17 예정 → 새벽 2시 실행).
# 어차피 실행 자체는 이 맥(self-hosted 러너)에서 돌기 때문에, 시각은 맥의 launchd가 잡는 편이 정확하다.
# 수동 실행(workflow_dispatch)은 큐 대기 없이 바로 시작된다.
#
# 사용: trigger.sh <워크플로 파일명> [gh workflow run 추가 인자…]
#   예) trigger.sh lesson-alert.yml -f mode=morning   ← 늦게 실행돼도 아침 알림으로 처리
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
LOG="$HOME/.swim-notice/trigger.log"
mkdir -p "$(dirname "$LOG")"
echo "[$(date '+%F %T')] trigger $*" >> "$LOG"

# 러너가 꺼져 있으면 먼저 켠다. 로그인 세션이 만료되면 러너가 재시도 없이 종료돼 며칠씩 멈춘 적이 있다(2026-12-22, 12-30).
# 이미 돌고 있으면 아무것도 하지 않는다(작업 중인 러너를 끊지 않도록 kickstart에 -k를 쓰지 않음).
# 여기서 실패해도 트리거는 계속한다 — 작업은 GitHub에서 최대 24시간 러너를 기다린다.
RUNNER_LABEL="${RUNNER_LABEL:-actions.runner.aminade-seongnam-swim.seongnam-mac}"
RUNNER_PLIST="${RUNNER_PLIST:-$HOME/Library/LaunchAgents/$RUNNER_LABEL.plist}"
runner_running() {
  local info
  info="$(launchctl print "gui/$(id -u)/$RUNNER_LABEL" 2>/dev/null)" || return 1
  grep -q '^[[:space:]]*state = running$' <<< "$info"
}
ensure_runner() {
  runner_running && return 0
  echo "[$(date '+%F %T')] 러너가 꺼져 있음 → 다시 켬" >> "$LOG"
  # launchd에 등록조차 안 된 상태면 등록부터 한다.
  launchctl print "gui/$(id -u)/$RUNNER_LABEL" >/dev/null 2>&1 \
    || launchctl bootstrap "gui/$(id -u)" "$RUNNER_PLIST" >> "$LOG" 2>&1 || true
  runner_running || launchctl kickstart "gui/$(id -u)/$RUNNER_LABEL" >> "$LOG" 2>&1 || true
  sleep 5
  if runner_running; then
    echo "[$(date '+%F %T')] 러너 켜짐" >> "$LOG"
  else
    echo "[$(date '+%F %T')] 러너 켜기 실패" >> "$LOG"
  fi
}
ensure_runner || true

gh workflow run "$1" --repo aminade/seongnam-swim "${@:2}" >> "$LOG" 2>&1 || echo "[$(date '+%F %T')] 실패: $1" >> "$LOG"
# 밤 점검 감시(runner-watch.yml)는 GitHub 예약이라, 저장소에 60일간 커밋이 없으면 꺼진다. 밤마다 켜 둔다(이미 켜져 있으면 변화 없음).
if [ "$1" = "update-schedule.yml" ]; then
  gh api -X PUT "repos/aminade/seongnam-swim/actions/workflows/runner-watch.yml/enable" >> "$LOG" 2>&1 || echo "[$(date '+%F %T')] 감시 켜기 실패" >> "$LOG"
fi
