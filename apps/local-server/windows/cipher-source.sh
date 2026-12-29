#!/usr/bin/env bash
set -euo pipefail
# Generate the portable amalgamation using upstream Tcl tools on Linux.
out="$(pwd)/.turbo/sqlcipher/source"
mkdir -p "$out"
work="$(mktemp -d)"
cd "$work"
curl -fsSL --retry 3 https://codeload.github.com/sqlcipher/sqlcipher/tar.gz/refs/tags/v4.22.0 -o source.tgz
echo 'da37fa00352b7f95fbea49edbe564bceb6279ba780fe011caf6c3bf4d9807089  source.tgz' | sha256sum -c -
tar -xzf source.tgz
cd sqlcipher-4.22.0
./configure --with-tempstore=yes CFLAGS="-DSQLITE_HAS_CODEC -DSQLITE_EXTRA_INIT=sqlcipher_extra_init -DSQLITE_EXTRA_SHUTDOWN=sqlcipher_extra_shutdown" LDFLAGS="-lcrypto"
make sqlite3.c
grep -q 'sqlcipher_extra_init' sqlite3.c
cp sqlite3.c sqlite3.h LICENSE.md LICENSE.txt SQLITE_LICENSE.md "$out"
cd "$out"
sha256sum sqlite3.c sqlite3.h > hashes.txt
