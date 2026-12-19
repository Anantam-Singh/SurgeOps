#!/bin/bash
# Round 3: exports one weekend-factor estimator on worlds with the given weekend-lift spread into dv/<name>/
# (then: python evalw.py <name> s1,s2,s3,s4,s5).
# usage: wvariants.sh <name> <mode> <spread> <catSpread> <seeds...>
S=../..
name=$1; mode=$2; sp=$3; csp=$4; shift 4
mkdir -p dv/$name
for s in "$@"; do n=${s#s}; WEEKEND_MODE=$mode WEEKEND_SPREAD=$sp WEEKEND_CAT_SPREAD=$csp node export.js $S dv/$name/$s.csv synth $n 14 7,9,11,13 14 2>dv/$name/$s.err & done
wait
