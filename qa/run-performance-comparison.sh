#!/usr/bin/env bash
# Requires two existing, synthetic-only Node previews; this script never builds.
# QA_BASELINE_URL=http://127.0.0.1:18941 QA_CANDIDATE_URL=http://127.0.0.1:18942 \
# QA_OUTPUT_DIR=/tmp/ne-perf-comparison PLAYWRIGHT_MODULE=/path/to/playwright node ...
set -eu
: "${QA_BASELINE_URL:?Provide an existing synthetic-only baseline preview}"
: "${QA_CANDIDATE_URL:?Provide an existing synthetic-only candidate preview}"
: "${PLAYWRIGHT_MODULE:?Provide the existing Playwright package}"
: "${QA_OUTPUT_DIR:?Provide a separate evidence directory}"
case "$QA_BASELINE_URL" in http://127.0.0.1:* ) ;; *) echo "Baseline must be loopback"; exit 2;; esac
case "$QA_CANDIDATE_URL" in http://127.0.0.1:* ) ;; *) echo "Candidate must be loopback"; exit 2;; esac
if [ "$QA_BASELINE_URL" = "$QA_CANDIDATE_URL" ]; then echo "Distinct preview ports required"; exit 2; fi
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$QA_OUTPUT_DIR/baseline" "$QA_OUTPUT_DIR/candidate"
root="$(cd "$QA_OUTPUT_DIR" && pwd)"
node_bin="${NODE_BIN:-node}"
base_exit=0
candidate_exit=0
QA_BASELINE=1 QA_APP_URL="$QA_BASELINE_URL" QA_OUTPUT_DIR="$root/baseline" "$node_bin" "$here/browser-performance.cjs" > "$root/baseline/run.log" 2>&1 || base_exit=$?
QA_BASELINE= QA_APP_URL="$QA_CANDIDATE_URL" QA_OUTPUT_DIR="$root/candidate" "$node_bin" "$here/browser-performance.cjs" > "$root/candidate/run.log" 2>&1 || candidate_exit=$?
printf 'Baseline exit=%s, candidate exit=%s\n' "$base_exit" "$candidate_exit"
cat "$root/baseline/run.log" "$root/candidate/run.log"
python3 - "$root" "$base_exit" "$candidate_exit" <<'PY'
import json,hashlib,sys
from pathlib import Path
root=Path(sys.argv[1])
summary={'baselineExit':int(sys.argv[2]),'candidateExit':int(sys.argv[3]),'notes':'Same synthetic UI fixture and browser instrumentation. Browser event counts and cancellation timing; no inference of backend compute, transferred bytes or global FPS. Any other changes in a consolidated candidate are not attributed to these fixes.'}
for name in ['baseline','candidate']:
 p=root/name/'performance-results.json'
 if p.is_file():
  raw=p.read_bytes();data=json.loads(raw);summary[name]={'sha256':hashlib.sha256(raw).hexdigest(),'results':data['results'],'errors':data['errors'],'blocked':data['blocked'],'reads':data['reads']}
path=root/'comparison.json'
path.write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary,indent=2))
PY
[ "$base_exit" = 0 ] && [ "$candidate_exit" = 0 ]
