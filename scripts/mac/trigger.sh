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
gh workflow run "$1" --repo aminade/seongnam-swim "${@:2}" >> "$LOG" 2>&1 || echo "[$(date '+%F %T')] 실패: $1" >> "$LOG"
# 밤 점검 감시(runner-watch.yml)는 GitHub 예약이라, 저장소에 60일간 커밋이 없으면 꺼진다. 밤마다 켜 둔다(이미 켜져 있으면 변화 없음).
if [ "$1" = "update-schedule.yml" ]; then
  gh api -X PUT "repos/aminade/seongnam-swim/actions/workflows/runner-watch.yml/enable" >> "$LOG" 2>&1 || echo "[$(date '+%F %T')] 감시 켜기 실패" >> "$LOG"
fi
