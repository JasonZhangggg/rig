#!/bin/bash
# bench/run.sh LABEL CMD : CPU seconds, wall, peak memory of one command and everything it starts.
label=$1; shift
t0=$(date +%s.%N); /usr/bin/time -f "%U %S %M" -o /tmp/time.txt bash -c "$*" > /tmp/out.txt 2>&1; code=$?
t1=$(date +%s.%N); read -r u s m < <(tail -1 /tmp/time.txt)
grep -aE "Test Files|Tests  |Duration|FAIL" /tmp/out.txt | tail -20
echo "BENCH|$label|cpu=$(echo "$u+$s"|bc)|wall=$(echo "$t1-$t0"|bc|cut -c1-6)|rssKB=$m|exit=$code"
