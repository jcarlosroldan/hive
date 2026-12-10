#!/bin/bash
cd "$(dirname "$0")/.."
for file in *.php php/*.php; do php -l "$file" > /dev/null && echo "ok $file compiles" || echo "fail $file compiles"; done
for file in js/*.js; do node --input-type=module --check < "$file" 2> /dev/null && echo "ok $file compiles" || echo "fail $file compiles"; done
