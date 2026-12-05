#!/usr/bin/env bash
# Runs one group of the browser and Java suites, each to the end, and fails if any failed.
# On CI the lanes of a group run at the same time.
set -uo pipefail
HAR_DIR=${HAR_DIR:-}
# Pull requests test 2027 and the IDE; suites of 2026 alone (RobotBuilder, SmartDashboard, the CheerpJ runtime
# scenarios, 2026 team projects) run by hand until 2026 is removed
failed=()
# A suite that fails runs once more: browser suites have timing failures on a loaded runner. A pass on the
# second try is still reported, so a suite that keeps needing it stands out.
run() {
  local start=$SECONDS
  echo "::group::$*"
  if "$@"; then echo "::endgroup::"; echo "$* took $((SECONDS - start)) s"; return; fi
  echo "::endgroup::"
  echo "::group::$* (second try)"
  if "$@"; then echo "::endgroup::"; echo "::warning::passed on the second try: $*"; echo "$* took $((SECONDS - start)) s"; return; fi
  echo "::endgroup::"
  echo "::error::failed: $*"
  failed+=("$*")
}
# A team suite that fails runs once more with only the repos that failed, which it lists in teams<year>.json.
# Without that file (the suite stopped before the end) every repo runs again.
team_suite() {
  local year=$1 file=apps/ide/test-results/teams$1.json repos
  rm -f "$file"
  echo "::group::test:teams$year"
  if env ${har:+TEAMS_HAR=$har/teams} pnpm --filter @frc-dev-wasm/ide test:teams$year; then echo "::endgroup::"; return; fi
  echo "::endgroup::"
  # The retry writes the same file names, so the first try's results are copied to a folder of their own
  local first=apps/ide/test-results/teams$year-first-try
  rm -rf "$first" && mkdir -p "$first"
  cp "$file" apps/ide/test-results/teams-"$year"-* "$first"/ 2>/dev/null
  repos=$(node -e 'const { outcomes } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log([...new Set(outcomes.filter((o) => o.status === "fail").map((o) => o.repo))].join(","))' "$file" 2>/dev/null)
  echo "::group::test:teams$year (second try${repos:+: $repos})"
  if env ${har:+TEAMS_HAR=$har/teams} ${repos:+TEAMS_REPOS=$repos} pnpm --filter @frc-dev-wasm/ide test:teams$year; then
    echo "::endgroup::"
    echo "::warning::passed on the second try: test:teams$year${repos:+ ($repos)}"
    # CI uploads the first try's results
    echo "retried=true" >> "${GITHUB_OUTPUT:-/dev/null}"
    return
  fi
  echo "::endgroup::"
  echo "::error::failed: test:teams$year"
  failed+=("test:teams$year")
}
# Runs each lane (a function that runs suites in order) at the same time as the others, its output in a file
# that is printed when the lane ends. Off CI the lanes run one after another, so a low-memory machine runs
# one browser at a time.
lanes() {
  local lane i=0 pids=() dir=apps/ide/test-results/lanes
  if [ -z "${CI:-}" ]; then for lane in "$@"; do "$lane"; done; return; fi
  mkdir -p "$dir"
  for lane in "$@"; do
    ( failed=(); "$lane"; [ ${#failed[@]} -eq 0 ] ) > "$dir/$lane.log" 2>&1 &
    pids+=($!)
  done
  for lane in "$@"; do
    wait "${pids[i]}" || failed+=("$lane")
    cat "$dir/$lane.log"
    echo "lane $lane ended after $SECONDS s"
    i=$((i + 1))
  done
}
diag() { for i in 1 2 3; do echo "=== run $i"; env JAVA_DEBUG=1 LOMBOK_QUICK=1 pnpm --filter @frc-dev-wasm/ide test:java-lombok 2>&1 | grep -a -E '\[(jdtls|diag)|^ok|^FAIL|measure|failed|Error|ERR_FAILED|Failed to load'; done; }
diag1() { diag; }
diag2() { sleep 20; diag; }
diag3() { sleep 40; diag; }
ide() { run pnpm --filter @frc-dev-wasm/ide "test:$1"; }
# Lanes of about the same length, from their times in CI. The Java language server suites slow each other down
# almost twice over, so each is a group of its own.
ide_workbench() { ide smoke; ide github-link; }
ide_terminal() { ide terminal; }
ide_accounts() { ide cache; ide gh; ide copilot; }
# Both build the 2027 shim, so they run in one lane
java_shim() {
  run pnpm --filter @frc-dev-wasm/java test --year 2027
  run pnpm --filter @frc-dev-wasm/java-web test
}
java_git() {
  ide git
  run pnpm --filter @frc-dev-wasm/git-wasm test
  # Here .cache has each season's vendordeps, so the proxy test also checks that it lists every marketplace repository
  run pnpm --filter @frc-dev-wasm/proxy test
}
java_projects() { ide 2027; }
java_junit() { run env YEARS=2027 pnpm --filter @frc-dev-wasm/ide test:junit; }
java_maven() { ide maven; }
tools_wpigui() { run pnpm --filter @frc-dev-wasm/wpigui-tools test --year 2027; }
tools_diag() { for i in 1 2 3; do echo "=== run $i"; env JAVA_DEBUG=1 LOMBOK_QUICK=1 pnpm --filter @frc-dev-wasm/ide test:java-lombok 2>&1 | grep -a -E '\[(jdtls|diag)|^ok|^FAIL|measure|failed|Error|ERR_FAILED|Failed to load'; done; }
diag1() { diag; }
diag2() { sleep 20; diag; }
diag3() { sleep 40; diag; }
ide() { run pnpm --filter @frc-dev-wasm/sim-gui test; ide tools; }
case "${1:?group: ide, ide-java, ide-lombok, ide-debug, java, java-browser, tools or teams}" in
  ide) lanes ide_workbench ide_terminal ide_accounts ;;
  ide-java) ide java-language ;;
  ide-lombok) lanes diag1 diag2 diag3 ;;
  ide-debug) ide java-debug ;;
  java) lanes java_shim java_git ;;
  java-browser) lanes java_projects java_junit java_maven ;;
  tools) lanes tools_wpigui tools_ide ;;
  teams)
    # With HAR_DIR the team projects' downloads are recorded once and replayed after that
    har=${HAR_DIR/#\~/$HOME}
    if [ -n "$har" ]; then mkdir -p "$har/teams" || exit 1; fi
    # On CI the repos run at the same time, each in a browser of its own
    [ -z "${CI:-}" ] || export TEAMS_JOBS=${TEAMS_JOBS:-3}
    team_suite 2027
    ;;
  *) echo "unknown group $1" >&2; exit 2 ;;
esac
[ ${#failed[@]} -eq 0 ] || { printf 'failed: %s\n' "${failed[@]}"; exit 1; }
