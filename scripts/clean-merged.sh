#!/usr/bin/env bash
# Removes local worktrees and branches whose work is already in the code branch. Never touches anything unmerged, dirty or locked.
#   scripts/clean-merged.sh [branch]           dry run: lists what would go and what stays (and why)
#   scripts/clean-merged.sh [branch] --apply   removes them (git worktree remove, git branch -d: both refuse unmerged or dirty work)
# A worktree goes when it is clean (no changed or untracked files; ignored build output goes with it) and its commit is in the branch.
set -uo pipefail; cd "$(dirname "$0")/.." || exit 1
BR=${1:-master}; [ "$BR" = --apply ] && BR=master; APPLY=; [[ " $* " == *" --apply "* ]] && APPLY=1
MAIN=$(git rev-parse --show-toplevel); gone=0; kept=0
run() { if [ -n "$APPLY" ]; then "$@" || echo "  (refused: kept)"; fi; }

while IFS= read -r line; do
  case $line in worktree\ *) WT=${line#worktree }; HEAD=; LOCK=; B=;; HEAD\ *) HEAD=${line#HEAD };; branch\ *) B=${line#branch refs/heads/};; locked*) LOCK=1;;
  "") [ "$WT" = "$MAIN" ] && continue
      why=; [ -n "$LOCK" ] && why=locked
      [ -z "$why" ] && [ ! -d "$WT" ] && { echo "prune  $WT (folder is gone)"; run git worktree prune; continue; }
      [ -z "$why" ] && [ -n "$(git -C "$WT" status --porcelain 2>/dev/null)" ] && why="uncommitted changes"
      [ -z "$why" ] && ! git merge-base --is-ancestor "$HEAD" "$BR" 2>/dev/null && why="commits not in $BR"
      if [ -n "$why" ]; then echo "keep   $WT ${B:+[$B] }($why)"; kept=$((kept+1))
      else echo "remove $WT ${B:+[$B]}"; gone=$((gone+1)); run git worktree remove --force "$WT"; fi;;
  esac
done < <(git worktree list --porcelain; echo)

# branches merged into BR (not BR, main, master, or the one checked out here); -d refuses anything unmerged
for b in $(git branch --merged "$BR" --format='%(refname:short)'); do
  case $b in "$BR"|main|master|"$(git branch --show-current)") continue;; esac
  echo "delete branch $b"; gone=$((gone+1)); run git branch -d "$b" >/dev/null
done
echo "$gone to remove, $kept kept${APPLY:+ (applied)}"; [ -n "$APPLY" ] || echo "dry run: add --apply"
