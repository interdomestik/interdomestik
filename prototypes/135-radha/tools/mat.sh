#!/bin/bash
# #135 · prototipi: mat HEAD-in e dosjes prototypes/135-radha në M5. Asnjë test, server ose shfletues në M4.
# Shërben dosjen e sha-s përmes Playwright (route); nuk e ndërron portën 4215.
# Përdorimi (nga rrënja e worktree-s): bash prototypes/135-radha/tools/mat.sh
set -uo pipefail
R=$(git rev-parse --show-toplevel) || exit 2
cd "$R" || exit 2
T=prototypes/135-radha
if [ -n "$(git status --porcelain -- "$T")" ]; then echo "KUJDES: ka ndryshime pa commit; matet vetëm HEAD."; fi
S=$(git rev-parse --short=9 HEAD)
ssh -o BatchMode=yes m5 "mkdir -p ~/g1-work/proto-$S/site ~/g1-work/proto-$S/run" || exit 3
git archive "HEAD:$T" | ssh m5 "tar -x -C ~/g1-work/proto-$S/site"
scp -q "$T/tools/sale-shots.mjs" "$T/tools/verify-one.mjs" "$T/tools/kontroll-one.mjs" "m5:g1-work/proto-$S/run/"
ssh -o BatchMode=yes m5 "export PATH=\$HOME/.nvm/versions/node/v24.15.0/bin:\$PATH; cd ~/g1-work/proto-$S/run && export SITE=\$HOME/g1-work/proto-$S/site;
  PARAM=r17 node sale-shots.mjs sale-r17 S,P 2>&1 | head -1 | cut -c1-1200;
  CAND=$S node verify-one.mjs proof > verify.log 2>&1; echo verify-exit=\$?;
  node kontroll-one.mjs kontroll-result.json > kontroll.log 2>&1; echo kontroll-exit=\$?"
V=${PROVAT:-/Volumes/Dev2TB/audits/lead22-orders/135-member-value}/verification-proto-$S; mkdir -p "$V"
scp -q -r "m5:g1-work/proto-$S/run/sale-r17" "m5:g1-work/proto-$S/run/proof" "m5:g1-work/proto-$S/run/kontroll-result.json" "m5:g1-work/proto-$S/run/verify.log" "$V/" 2>/dev/null
python3 - "$V" "$S" <<'PY'
import json, sys
V, S = sys.argv[1:3]
out = {'sha': S}
try:
    r = json.load(open(f'{V}/sale-r17/sale-results.json')); out['faqjaEPare'] = f"{sum(1 for x in r if x['pass'])}/{len(r)}"; out['faqjaDeshton'] = [x['v'] + '-' + x['loc'] + '-' + x['pn'] for x in r if not x['pass']][:12]
except Exception as e: out['faqjaEPare'] = 'mungon: ' + str(e)[:80]
try:
    d = json.load(open(f'{V}/proof/v135-results.json'))
    bad = [c['loc'] + '-' + c['profile'] + '-' + c['screen'] for c in d['checks'] if c['overflowX'] > 0 or c['small'] or c['banned'] or c['priceOnHome'] or c['errors'] or c['lang'] != c['loc']]
    out['rrjedha'] = f"{len(d['checks']) - len(bad)}/{len(d['checks'])}"; out['rrjedhaDeshton'] = bad[:12]; out['wp18'] = [w['pass'] for w in d.get('wp18', [])]; out['gabime'] = d.get('errors', [])[:3]
    t = d.get('tiles', []); out['pllakat'] = f"{sum(1 for x in t if x['pass'])}/{len(t)}"; out['pllakatDeshton'] = [x['loc'] + '-' + x['id'] for x in t if not x['pass']]
    n = d.get('nav17', []); out['anetari17'] = f"{sum(1 for x in n if x['pass'])}/{len(n)}"; out['anetari17Deshton'] = [x['loc'] + '-' + x['name'] for x in n if not x['pass']]
except Exception as e: out['rrjedha'] = 'mungon: ' + str(e)[:80]
try:
    k = json.load(open(f'{V}/kontroll-result.json')); out['kontroll'] = f"{len([f for f in k['fails'] if f.strip()])} dështime · {k['tok'][:80]}"
except Exception as e: out['kontroll'] = 'mungon: ' + str(e)[:80]
print(json.dumps(out, ensure_ascii=False, indent=1)); print('Provat:', V)
PY
