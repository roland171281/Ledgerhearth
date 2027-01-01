#!/usr/bin/env bash
#
# Ledgerhearth – Test runner (documented)
# ===================================
#
# Runs the automated tests for the Hosting/Browser version in a clean,
# traceable way. Prints a header per suite, live progress (each test is
# reported when it completes), and a final summary.
#
# WHY SPLIT (important):
#   The E2E tests launch a real headless Chrome (Playwright) and a real server;
#   the API tests create many in-memory PGlite DBs. When both run in the same
#   `node --test` process, the run reproducibly hangs before the first test
#   output in this environment. Therefore suites run SEQUENTIALLY in separate
#   processes. This is fast (~16s total) and stable.
#
# PREREQUISITES:
#   - ./node_modules/electron/dist/electron present (Electron provides the
#     Node runtime; a separate `node` on PATH is NOT required).
#   - For E2E: system Chrome at /usr/bin/google-chrome-stable
#     (or set CHROME_BIN) and playwright-core in node_modules.
#
# USAGE:
#   ./scripts/run-tests.sh [suite] [--verbose]
#
# Suites:
#   all      (default) everything: "fast" (no browser E2E) first, then E2E
#   fast     everything except browser E2E (API/Auth/History/Tags/Tasks/Misc/
#            Attachments/Migration/Unit/Due dates/UI-Contract) – quick, for refactors
#   api      API/integration tests + migration
#   unit     pure unit tests (store/auth/dates) – fastest
#   ui       UI contract (static) + browser E2E (Playwright)
#   static   UI contract only (static, no browser)
#   e2e      browser E2E only (Playwright, real Chrome, real server)
#   list     show which test files would run per suite
#   help     this help
#
# Examples:
#   ./scripts/run-tests.sh                 # everything
#   ./scripts/run-tests.sh fast            # quick refactor round (no E2E)
#   ./scripts/run-tests.sh e2e             # browser E2E only
#   ./scripts/run-tests.sh unit --verbose  # unit tests with full TAP output
#
# Exit code: 0 when all selected suites are green, otherwise 1.
set -uo pipefail

# --- Paths / defaults -------------------------------------------------------
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ELECTRON_BIN="${ELECTRON_BIN:-$ROOT_DIR/node_modules/electron/dist/electron}"
CHROME_BIN_DEFAULT="/usr/bin/google-chrome-stable"

# Colors only when stdout is a TTY (or FORCE_COLOR=1)
if [[ -t 1 || "${FORCE_COLOR:-0}" == "1" ]]; then
  C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
  C_GREEN=$'\033[32m'; C_RED=$'\033[31m'; C_YELLOW=$'\033[33m'; C_CYAN=$'\033[36m'
else
  C_RESET=''; C_BOLD=''; C_DIM=''; C_GREEN=''; C_RED=''; C_YELLOW=''; C_CYAN=''
fi

# --- Test suites (file lists) -----------------------------------------------
# "fast" = everything except browser E2E: stable, fast, ideal for refactors.
FAST_TESTS=(
  tests/architecture.test.js
  tests/content-search-controller.unit.test.js
  tests/comment-aware-line-count.unit.test.js
  tests/source-documentation-checks.unit.test.js
  tests/api.admin.test.js
  tests/admin-policy.unit.test.js
  tests/project-access-matrix.unit.test.js
  tests/api.attachments.test.js
  tests/image-dimensions-migration.unit.test.js
  tests/api.auth.test.js
  tests/api.setup-race.test.js
  tests/api.history.test.js
  tests/api.links.test.js
  tests/api.search.test.js
  tests/api.misc.test.js
  tests/api.projects.test.js
  tests/api.project-comments.test.js
  tests/api.day-extras.authorization.test.js
  tests/api.task-assignment.test.js
  tests/task-assignment-policy.unit.test.js
  tests/api.task-capabilities.test.js
  tests/api.task-owner-capabilities.test.js
  tests/api.task-restore-ownership.test.js
  tests/api.document-link-projection.test.js
  tests/api.work-log-authorization.test.js
  tests/project-journal-authorization.unit.test.js
  tests/api.project-sharing.test.js
  tests/api.project-page-order-authorization.test.js
  tests/api.project-page-read-policy.test.js
  tests/api.project-lifecycle-authorization.test.js
  tests/api.project-management-authorization.test.js
  tests/sse.api.test.js
  tests/api.tags.test.js
  tests/api.system.test.js
  tests/api.tasks.test.js
  tests/api.version.test.js
  tests/auth-boundary.unit.test.js
  tests/user-account-policy.unit.test.js
  tests/attachment-repository.unit.test.js
  tests/server-startup.test.js
  tests/auth.unit.test.js
  tests/authorization-coverage.unit.test.js
  tests/project-access.unit.test.js
  tests/task-owner-policy.unit.test.js
  tests/repository-authorization.unit.test.js
  tests/project-repo-assignment.unit.test.js
  tests/history-repository-policy.unit.test.js
  tests/document-preservation.unit.test.js
  tests/project-owner-remediation.unit.test.js
  tests/diary-authorization.unit.test.js
  tests/task-routes-worklog-policy.unit.test.js
  tests/project-lifecycle-authorization.unit.test.js
  tests/link-service-policy.unit.test.js
  tests/pages-policy.unit.test.js
  tests/policy-dependency-validation.unit.test.js
  tests/pages-task-authorization.unit.test.js
  tests/browser-coverage.unit.test.js
  tests/config-env.unit.test.js
  tests/api.document-format.test.js
  tests/db.migrator.test.js
  tests/documents.unit.test.js
  tests/documents.markdown-tables.unit.test.js
  tests/documents.links.unit.test.js
  tests/documents.blocks.unit.test.js
  tests/due-date.unit.test.js
  tests/font-size.unit.test.js
  tests/i18n.test.js
  tests/mcp.test.js
  tests/mcp.search.test.js
  tests/mcp.projects.test.js
  tests/mcp.authorization-matrix.test.js
  tests/mcp.http.test.js
  tests/migration.test.js
  tests/settings.unit.test.js
  tests/sse.unit.test.js
  tests/store.unit.test.js
  tests/themes.unit.test.js
  tests/today.unit.test.js
  tests/ui.static.test.js
  tests/update-check.unit.test.js
  tests/system-status.unit.test.js
  tests/upgrade-helper.unit.test.js
  tests/upgrade-client.unit.test.js
  tests/upgrade.unit.test.js
)

# Browser E2E (Playwright + real headless Chrome + real server).
E2E_TESTS=(
  tests/ui.e2e.test.js
  tests/ui.week.e2e.test.js
  tests/ui.views.e2e.test.js
  tests/ui.editor-integration.e2e.test.js
  tests/ui.editor-block-cleanup.e2e.test.js
  tests/ui.interactions.e2e.test.js
  tests/ui.heute-projects.e2e.test.js
  tests/ui.projects.e2e.test.js
  tests/ui.project-comments.e2e.test.js
  tests/ui.pages.e2e.test.js
  tests/ui.project-page-creation.e2e.test.js
  tests/ui.project-page-reorder.e2e.test.js
  tests/ui.editor.e2e.test.js
  tests/ui.editor-formatting.e2e.test.js
  tests/ui.editor-inline-code.e2e.test.js
  tests/ui.editor-code-highlight.e2e.test.js
  tests/ui.editor-menu-overlay.e2e.test.js
  tests/ui.editor-tables.e2e.test.js
  tests/ui.editor-callouts.e2e.test.js
  tests/ui.editor-math.e2e.test.js
  tests/ui.editor-math-pages.e2e.test.js
  tests/ui.links.e2e.test.js
  tests/ui.search.e2e.test.js
  tests/ui.editor-mermaid.e2e.test.js
  tests/ui.project-card-layout.e2e.test.js
  tests/ui.project-layout.e2e.test.js
  tests/ui.project-outline.e2e.test.js
  tests/ui.image-layout.e2e.test.js
  tests/ui.project-picker.e2e.test.js
  tests/regressions.e2e.test.js
  tests/regressions.keyboard-due.e2e.test.js
  tests/regressions.hours-media.e2e.test.js
)

UNIT_TESTS=(
  tests/content-search-controller.unit.test.js
  tests/comment-aware-line-count.unit.test.js
  tests/source-documentation-checks.unit.test.js
  tests/attachment-repository.unit.test.js
  tests/image-dimensions-migration.unit.test.js
  tests/auth-boundary.unit.test.js
  tests/user-account-policy.unit.test.js
  tests/auth.unit.test.js
  tests/authorization-coverage.unit.test.js
  tests/project-access.unit.test.js
  tests/project-access-matrix.unit.test.js
  tests/task-owner-policy.unit.test.js
  tests/admin-policy.unit.test.js
  tests/project-journal-authorization.unit.test.js
  tests/repository-authorization.unit.test.js
  tests/project-repo-assignment.unit.test.js
  tests/task-assignment-policy.unit.test.js
  tests/history-repository-policy.unit.test.js
  tests/document-preservation.unit.test.js
  tests/project-owner-remediation.unit.test.js
  tests/diary-authorization.unit.test.js
  tests/task-routes-worklog-policy.unit.test.js
  tests/project-lifecycle-authorization.unit.test.js
  tests/link-service-policy.unit.test.js
  tests/pages-policy.unit.test.js
  tests/policy-dependency-validation.unit.test.js
  tests/pages-task-authorization.unit.test.js
  tests/browser-coverage.unit.test.js
  tests/config-env.unit.test.js
  tests/documents.unit.test.js
  tests/documents.markdown-tables.unit.test.js
  tests/documents.links.unit.test.js
  tests/documents.blocks.unit.test.js
  tests/due-date.unit.test.js
  tests/font-size.unit.test.js
  tests/i18n.test.js
  tests/settings.unit.test.js
  tests/sse.unit.test.js
  tests/store.unit.test.js
  tests/themes.unit.test.js
  tests/today.unit.test.js
  tests/update-check.unit.test.js
  tests/system-status.unit.test.js
  tests/upgrade-helper.unit.test.js
  tests/upgrade-client.unit.test.js
  tests/upgrade.unit.test.js
)

API_TESTS=(
  tests/api.admin.test.js
  tests/api.attachments.test.js
  tests/api.auth.test.js
  tests/api.setup-race.test.js
  tests/api.history.test.js
  tests/api.links.test.js
  tests/api.search.test.js
  tests/api.misc.test.js
  tests/api.projects.test.js
  tests/api.project-comments.test.js
  tests/api.day-extras.authorization.test.js
  tests/api.task-assignment.test.js
  tests/api.task-capabilities.test.js
  tests/api.task-owner-capabilities.test.js
  tests/api.task-restore-ownership.test.js
  tests/api.document-link-projection.test.js
  tests/api.work-log-authorization.test.js
  tests/api.project-sharing.test.js
  tests/api.project-page-order-authorization.test.js
  tests/api.project-page-read-policy.test.js
  tests/api.project-lifecycle-authorization.test.js
  tests/api.project-management-authorization.test.js
  tests/sse.api.test.js
  tests/api.tags.test.js
  tests/api.system.test.js
  tests/api.tasks.test.js
  tests/api.version.test.js
  tests/server-startup.test.js
  tests/api.document-format.test.js
  tests/db.migrator.test.js
  tests/mcp.test.js
  tests/mcp.search.test.js
  tests/mcp.projects.test.js
  tests/mcp.authorization-matrix.test.js
  tests/mcp.http.test.js
  tests/migration.test.js
)

STATIC_TESTS=(
  tests/architecture.test.js
  tests/ui.static.test.js
)

usage() {
  # Print the documented header above as help (without the shebang line).
  sed -n '2,/^# Exit-Code:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

# --- Arguments --------------------------------------------------------------
SUITE="all"
VERBOSE=0
for arg in "$@"; do
  case "$arg" in
    all|fast|api|unit|ui|static|e2e|list|help|-h|--help) SUITE="$arg" ;;
    --verbose|-v) VERBOSE=1 ;;
    *)
      echo "${C_RED}Unbekanntes Argument:${C_RESET} $arg" >&2
      echo "Nutze: $0 [all|fast|api|unit|ui|static|e2e|list|help] [--verbose]" >&2
      exit 2
      ;;
  esac
done

if [[ "$SUITE" == "help" || "$SUITE" == "-h" || "$SUITE" == "--help" ]]; then
  usage
  exit 0
fi

print_suite() {
  local name="$1"; shift
  echo "${C_BOLD}${C_CYAN}== Suite: ${name} (${#} Datei(en)) ==${C_RESET}"
  for f in "$@"; do echo "   - $f"; done
}

if [[ "$SUITE" == "list" ]]; then
  echo "${C_BOLD}Geplante Test-Suiten${C_RESET} (Ausführung: 'all' = fast, dann e2e getrennt)"
  echo
  print_suite "fast (ohne Browser-E2E)" "${FAST_TESTS[@]}"
  echo
  print_suite "e2e (Browser/Playwright)" "${E2E_TESTS[@]}"
  echo
  echo "${C_DIM}Einzel-Suiten: unit (${#UNIT_TESTS[@]}), api (${#API_TESTS[@]}), static (${#STATIC_TESTS[@]}), e2e (${#E2E_TESTS[@]})${C_RESET}"
  exit 0
fi

# --- Preconditions ----------------------------------------------------------
if [[ ! -x "$ELECTRON_BIN" ]]; then
  echo "${C_RED}Error:${C_RESET} Electron/Node runtime not found: $ELECTRON_BIN" >&2
  echo "Note: 'node' may not be on PATH in this environment; the runner uses Electron as the Node runtime." >&2
  echo "Install dependencies (electron) or set ELECTRON_BIN." >&2
  exit 2
fi

needs_e2e=0
case "$SUITE" in
  all|ui|e2e) needs_e2e=1 ;;
esac
if [[ "$needs_e2e" -eq 1 ]]; then
  if [[ ! -d "$ROOT_DIR/node_modules/playwright-core" ]]; then
    echo "${C_RED}Error:${C_RESET} playwright-core missing (node_modules/playwright-core)." >&2
    echo "Install it (devDependency) or use the 'fast' suite without browser E2E." >&2
    exit 2
  fi
  CHROME_BIN="${CHROME_BIN:-$CHROME_BIN_DEFAULT}"
  if [[ ! -x "$CHROME_BIN" ]]; then
    echo "${C_RED}Error:${C_RESET} Chrome/Chromium for E2E not found: $CHROME_BIN" >&2
    echo "Set CHROME_BIN to a headless-capable Chromium/Chrome." >&2
    exit 2
  fi
  export CHROME_BIN
fi

# --- Execution -------------------------------------------------------------
TOTAL_PASS=0
TOTAL_FAIL=0
TOTAL_SKIP=0
TOTAL_FILES=0
FAILED_SUITES=()

# Runs a suite. Each file runs as its OWN process (separately) – this is
# critical for stability in this environment (large combined electron-node
# --test runs with PGlite/Playwright reproducibly hang). Each test produces
# a live PASS/FAIL/SKIP line = progress.
# Args: <suite-name> <file1> [file2 ...]
run_suite() {
  local name="$1"; shift
  local -a files=("$@")
  local suite_pass=0 suite_fail=0 suite_skip=0
  local suite_rc=0
  local idx=0
  TOTAL_FILES=$((TOTAL_FILES + ${#files[@]}))

  echo
  echo "${C_BOLD}${C_CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C_RESET}"
  echo "${C_BOLD}Suite: ${name}${C_RESET}  ${C_DIM}(${#files[@]} file(s), one process per file)${C_RESET}"
  echo "${C_DIM}Start: $(date '+%H:%M:%S')${C_RESET}"

  for f in "${files[@]}"; do
    idx=$((idx + 1))
    echo
    echo "${C_BOLD}[${idx}/${#files[@]}]${C_RESET} ${f}"

    local log_file
    log_file="$(mktemp -t mytodos-test.XXXXXX.log)"

    # node --test via Electron Node runtime (no 'node' on PATH needed).
    # TAP: 'ok'/'not ok' per test = live progress.
    # Top-level tests within a file must also be serial: parallel PGlite
    # initialisation can deadlock in the Electron Node runtime.
    local cmd=( "$ELECTRON_BIN" --test --test-concurrency=1 )
    local rc=0
    if [[ "$VERBOSE" -eq 1 ]]; then
      ELECTRON_RUN_AS_NODE=1 "${cmd[@]}" "$f" 2>&1 | tee "$log_file"
      rc=${PIPESTATUS[0]}
    else
      ELECTRON_RUN_AS_NODE=1 "${cmd[@]}" "$f" 2>&1 \
        | tee "$log_file" \
        | python3 -u -c '
import sys, re, os
use_color = sys.stdout.isatty() or os.environ.get("FORCE_COLOR") == "1"
GREEN  = "\033[32m" if use_color else ""
RED    = "\033[31m" if use_color else ""
YELLOW = "\033[33m" if use_color else ""
DIM    = "\033[2m"  if use_color else ""
BOLD   = "\033[1m"  if use_color else ""
RESET  = "\033[0m"  if use_color else ""

ok = fail = skip = 0
current_fail = []
in_fail = False

def flush_fail():
    global current_fail, in_fail
    if current_fail:
        for l in current_fail:
            print("      " + DIM + l + RESET)
        current_fail = []
    in_fail = False

for raw in sys.stdin:
    line = raw.rstrip("\n")
    m_ok = re.match(r"^ok (\d+) - (.*)", line)
    m_not = re.match(r"^not ok (\d+) - (.*)", line)
    if m_ok:
        flush_fail()
        name = m_ok.group(2)
        if "# SKIP" in name:
            skip += 1
            clean = name.replace("# SKIP", "(skip)").strip()
            print(f"  {YELLOW}SKIP{RESET}  {clean}")
        else:
            ok += 1
            print(f"  {GREEN}PASS{RESET}  {name}")
        continue
    if m_not:
        flush_fail()
        fail += 1
        print(f"  {RED}FAIL{RESET}  {m_not.group(2)}")
        in_fail = True
        continue
    if in_fail:
        if line.startswith("  ") or line.startswith("\t") or line.strip() in ("---", "..."):
            current_fail.append(line)
            continue
        else:
            flush_fail()
    if line.startswith("# "):
        print(f"  {DIM}{line}{RESET}")
    elif line.startswith("1..") or line.strip() == "" or line.startswith("TAP version"):
        pass
    else:
        if line.strip():
            print(f"  {DIM}{line}{RESET}")
flush_fail()
total = ok + fail + skip
color = GREEN if fail == 0 else RED
print(f"  {DIM}-- {color}{ok} pass, {fail} fail, {skip} skip{RESET}{DIM} (gesamt {total}) --{RESET}")
'
      rc=${PIPESTATUS[0]}
    fi

    local f_pass f_fail f_skip f_dur
    f_pass=$(grep -c "^ok " "$log_file" 2>/dev/null || true)
    f_skip=$(grep -c "^ok .*# SKIP" "$log_file" 2>/dev/null || true)
    f_pass=$((f_pass - f_skip))
    f_fail=$(grep -c "^not ok " "$log_file" 2>/dev/null || true)
    f_dur=$(grep "^# duration_ms " "$log_file" | tail -1 | awk '{print $3}')
    f_dur=${f_dur:-?}

    suite_pass=$((suite_pass + f_pass))
    suite_fail=$((suite_fail + f_fail))
    suite_skip=$((suite_skip + f_skip))

    if [[ "$rc" -ne 0 || "$f_fail" -gt 0 ]]; then
      echo "  ${C_RED}↳ File FAILED${C_RESET} ${C_DIM}(rc=$rc, ${f_dur}ms)  Log: $log_file${C_RESET}"
      suite_rc=1
    else
      rm -f "$log_file"
    fi
  done

  TOTAL_PASS=$((TOTAL_PASS + suite_pass))
  TOTAL_FAIL=$((TOTAL_FAIL + suite_fail))
  TOTAL_SKIP=$((TOTAL_SKIP + suite_skip))

  echo
  if [[ "$suite_rc" -ne 0 || "$suite_fail" -gt 0 ]]; then
    echo "  ${C_RED}${C_BOLD}✖ Suite '${name}' FAILED${C_RESET} ${C_DIM}(pass=$suite_pass fail=$suite_fail skip=$suite_skip)${C_RESET}"
    FAILED_SUITES+=("$name")
  else
    echo "  ${C_GREEN}${C_BOLD}✔ Suite '${name}' green${C_RESET} ${C_DIM}(pass=$suite_pass fail=$suite_fail skip=$suite_skip)${C_RESET}"
  fi

  return "$suite_rc"
}

# --- Dispatch ---------------------------------------------------------------
echo "${C_BOLD}Ledgerhearth Test Runner${C_RESET}"
echo "${C_DIM}Root:    $ROOT_DIR${C_RESET}"
echo "${C_DIM}Runtime: $ELECTRON_BIN (ELECTRON_RUN_AS_NODE=1)${C_RESET}"
echo "${C_DIM}Suite:   $SUITE${C_RESET}"
if [[ "$needs_e2e" -eq 1 ]]; then
  echo "${C_DIM}Chrome:  ${CHROME_BIN:-$CHROME_BIN_DEFAULT}${C_RESET}"
fi
echo "${C_DIM}Note: suites run separately (stable & with progress). A combined node --test run of all files hangs in this environment.${C_RESET}"

run_e2e()   { run_suite "e2e (Browser/Playwright)" "${E2E_TESTS[@]}"; }
run_unit()  { run_suite "unit (store/auth)" "${UNIT_TESTS[@]}"; }
run_api()   { run_suite "api + migration (HTTP/Store/DB)" "${API_TESTS[@]}"; }
run_static(){ run_suite "ui-static (HTML/Contract)" "${STATIC_TESTS[@]}"; }

# "fast" intentionally split into 3 separate processes (not one big process):
# - faster visible progress per block
# - more stable (a single large 10-file Electron test process can hang in this environment)
run_fast() {
  run_unit
  run_api
  run_static
}

case "$SUITE" in
  all)
    run_fast
    run_e2e
    ;;
  fast)   run_fast ;;
  e2e)    run_e2e ;;
  unit)   run_unit ;;
  api)    run_api ;;
  static) run_static ;;
  ui)
    run_static
    run_e2e
    ;;
  *)
    echo "${C_RED}Unknown suite:${C_RESET} $SUITE" >&2
    exit 2
    ;;
esac

# --- Overall result ---------------------------------------------------------
echo
echo "${C_BOLD}${C_CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C_RESET}"
TOTAL=$((TOTAL_PASS + TOTAL_FAIL + TOTAL_SKIP))
if [[ "$TOTAL_FAIL" -eq 0 && ${#FAILED_SUITES[@]} -eq 0 ]]; then
  echo "${C_GREEN}${C_BOLD}OVERALL: GREEN${C_RESET}  ${C_GREEN}${TOTAL_PASS} pass${C_RESET}, ${TOTAL_FAIL} fail, ${TOTAL_SKIP} skip  ${C_DIM}(${TOTAL} tests in ${TOTAL_FILES} file(s))${C_RESET}"
  exit 0
else
  echo "${C_RED}${C_BOLD}OVERALL: FAILED${C_RESET}  ${TOTAL_PASS} pass, ${C_RED}${TOTAL_FAIL} fail${C_RESET}, ${TOTAL_SKIP} skip  ${C_DIM}(${TOTAL} tests in ${TOTAL_FILES} file(s))${C_RESET}"
  echo "${C_RED}Failed suites:${C_RESET} ${FAILED_SUITES[*]}"
  exit 1
fi
