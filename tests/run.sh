#!/bin/bash
cd "$(dirname "$0")/.."
export HIVE_ROOT=$(mktemp -d) HIVE_URL=http://127.0.0.1:8090 MYSQL_PWD=hive_test
trap 'kill $server 2> /dev/null; rm -rf "$HIVE_ROOT"' EXIT
tar --exclude=./.git --exclude=./.env --exclude=./img/emoji --exclude=./img/emoji.json --exclude=./img/avatar --exclude=./pictures -cf - . | tar -xf - -C "$HIVE_ROOT"
mkdir "$HIVE_ROOT/img/emoji" "$HIVE_ROOT/img/avatar" "$HIVE_ROOT/pictures"
php -r 'imagewebp(imagecreatetruecolor(1, 1), $argv[1]);' "$HIVE_ROOT/img/emoji/60fps-parrot.webp"
echo '[["60fps-parrot","60fps parrot"]]' > "$HIVE_ROOT/img/emoji.json"
printf 'URL=%s\nDB_HOST=%s\nDB_NAME=hive_test\nDB_USER=hive_test\nDB_PASSWORD=hive_test\nMAILER_URL=\nMAILER_PASS=\nVAPID_KEY=%s\n' "$HIVE_URL" "${DB_HOST:-localhost}" "$(openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 | openssl pkcs8 -topk8 -nocrypt -outform DER | base64 -w0)" > "$HIVE_ROOT/.env"
(cd "$HIVE_ROOT" && exec php -S 127.0.0.1:8090 tests/router.php 2> /dev/null) & server=$!
until curl -s "$HIVE_URL" > /dev/null; do sleep .2; done
output=$(bash tests/check.sh; for test in api ui; do
	mysql -h "${DB_HOST:-localhost}" -u hive_test -e 'DROP DATABASE IF EXISTS hive_test; CREATE DATABASE hive_test'
	mysql -h "${DB_HOST:-localhost}" -u hive_test hive_test < schema.sql
	python3 tests/$test.py 2>&1
done)
grep -v '^ok' <<< "$output"
echo "$(grep -c '^ok' <<< "$output") passed, $(grep -vc '^ok' <<< "$output") failed"
! grep -qv '^ok' <<< "$output"
