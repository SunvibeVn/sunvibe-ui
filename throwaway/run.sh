#!/usr/bin/env bash
# Four copies of the tree, one shard of the breaks in each; the tooling test and the lists beside them.
set -u
ROOT=$PWD; OUT=/tmp/out; mkdir -p $OUT
copy(){ mkdir -p $1; tar --exclude=./node_modules --exclude=./.git -cf - . | tar -xf - -C $1; cp -al node_modules $1/node_modules; }
for i in 0 1 2 3; do copy /tmp/s$i; node -e 'const l=JSON.parse(require("fs").readFileSync("throwaway/a38.json","utf8"));require("fs").writeFileSync(process.argv[2],JSON.stringify(l.filter((_,i)=>i%4==+process.argv[1])))' $i /tmp/s$i/shard.json; done
copy /tmp/tool; pids=()
for i in 0 1 2 3; do (cd /tmp/s$i && node throwaway/breaks.mjs shard.json > $OUT/s$i 2>&1) & pids+=($!); done
(cd /tmp/tool
 echo "== TOOLING green"; node --test scripts/tests/e2e-evidence.test.mjs 2>&1 | grep -E "^(not ok|ok|✖|✔|ℹ (tests|pass|fail))"
 cp throwaway/run-versions.old.txt e2e/support/run-versions.ts
 echo "== TOOLING red on the old run-versions.ts"; node --test --test-name-pattern="paper path" scripts/tests/e2e-evidence.test.mjs 2>&1 | grep -E "^(not ok|ok|✖|✔|ℹ (tests|pass|fail))|did not match" | head -8) > $OUT/tool 2>&1 & pids+=($!)
(list(){ npx playwright test -c playwright.workspace.config.ts --list 2>&1; }
 list > /tmp/today; echo "== LIST today"; tail -1 /tmp/today; echo "inventory-intake $(grep -c 'inventory-intake.spec' /tmp/today), requalification $(grep -c 'requalification.spec' /tmp/today), paper-owner $(grep -c 'paper-owner' /tmp/today)"
 echo "== LIST false"; E2E_PAPER_PATH=false list | tail -1
 echo "== LIST paper"; E2E_PAPER_PATH=true list
 echo "== LIST yes"; E2E_PAPER_PATH=yes list | grep -i error | head -3) > $OUT/zlist 2>&1 & pids+=($!)
bad=0; for p in "${pids[@]}"; do wait $p || bad=1; done
cat $OUT/*; echo "THROWAWAY exit $bad"; exit $bad
