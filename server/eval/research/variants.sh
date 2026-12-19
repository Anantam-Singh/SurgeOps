#!/bin/bash
# Exports one profile-estimator variant for the given worlds into dv/<name>/ (then: python evalv.py <name> s1,s2,...).
# usage: variants.sh <name> '<json>' <seeds...>
# The v6 experiments set SURGEOPS_PROFILE_EXP (levelDays, trimZ, defestivalize, cleanShares, festivalMidpoint,
# festivalRatio, legacyLevel) and SHARE_PASSES_EXP / TRIM_Z_EXP through a temporary switch in
# demandForecastModel.js that was removed once the settings were chosen; the shipped code is the chosen variant.
S=../..
name=$1; json=$2; shift 2
mkdir -p dv/$name
for s in "$@"; do
  if [[ $s == big* ]]; then n=${s#big}; SURGEOPS_PROFILE_EXP="$json" node export2.js $S dv/$name/$s.csv synth $n 30 22,24,26,28 21 2>/dev/null &
  else n=${s#s}; SURGEOPS_PROFILE_EXP="$json" node export2.js $S dv/$name/$s.csv synth $n 14 7,9,11,13 14 2>/dev/null & fi
done
wait
