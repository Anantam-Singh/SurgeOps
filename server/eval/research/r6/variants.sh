#!/bin/bash
# Round 6: exports lab rows with the hourly pattern cleaned (temporary SURGEOPS_SHARE_* switches in computeHourShares)
# for both practice world sets and both views of your orders. The switches were removed once v10 adopted
# passes 2, z 3.5, est: the arguments now change nothing and every tag gets v10's rows.
# usage: r6/variants.sh <tag> <passes> <z> <phi: est|poisson>
S=../..; tag=$1; export SURGEOPS_SHARE_PASSES=$2 SURGEOPS_SHARE_Z=$3 SURGEOPS_SHARE_PHI=$4
mkdir -p dv/Wsame_$tag dv/Wvar_$tag
for s in s1 s2 s3 s4 s5; do n=${s#s}
  WEEKEND_MODE=robust WEEKEND_SPREAD=0 WEEKEND_CAT_SPREAD=0 node export.js $S dv/Wsame_$tag/$s.csv synth $n 14 7,9,11,13 14 2>dv/Wsame_$tag/$s.err &
  WEEKEND_MODE=robust WEEKEND_SPREAD=0.15 WEEKEND_CAT_SPREAD=0.05 node export.js $S dv/Wvar_$tag/$s.csv synth $n 14 7,9,11,13 14 2>dv/Wvar_$tag/$s.err &
done
node r4/dbrows.js $S dv/DB_$tag/db.csv 2>/dev/null &
node r6/dbrows_aligned.js $S dv/DBal_$tag/db.csv 1796852712850 2>/dev/null &
wait
