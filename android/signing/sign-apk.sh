#!/usr/bin/env bash
# Signs an APK for release: sign-apk.sh <in.apk> <out.apk>
#
# The first key was published in this repo, so texō moved to a new one. The lineage file (public, not a secret)
# proves the move, so phones with an older texō accept the update and keep its notes, and then refuse anything
# signed with only the old key. Android 8.1 and older can't follow a key change and still see the old key.
#
# ANDROID_SIGNING is a base64 .tar.gz with old.keystore, new.keystore and passwords.env. It is a GitHub secret.
set -euo pipefail

: "${ANDROID_SIGNING:?The ANDROID_SIGNING secret is missing}"
HERE="$(cd "$(dirname "$0")" && pwd)"
APKSIGNER="$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -n 1)"
# The new key, from: apksigner verify --print-certs
NEW_CERT=170d23af22e225dc8e3a6c656f24f17936a9d7e44f1d2f2df1ba068cd32e563e

KEYS="$(mktemp -d)"
trap 'rm -rf "$KEYS"' EXIT
printf '%s' "$ANDROID_SIGNING" | base64 --decode | tar -xzf - -C "$KEYS"
set -a
. "$KEYS/passwords.env"
set +a

"$APKSIGNER" sign \
  --ks "$KEYS/old.keystore" --ks-key-alias notes --ks-pass env:OLD_PASS --key-pass env:OLD_KEY_PASS \
  --next-signer --ks "$KEYS/new.keystore" --ks-key-alias texo --ks-pass env:NEW_PASS --key-pass env:NEW_PASS \
  --lineage "$HERE/lineage" --rotation-min-sdk-version 28 --v4-signing-enabled false \
  --out "$2" "$1"

# Never publish an APK that phones would reject or that still counts as signed with the old key
"$APKSIGNER" verify --min-sdk-version 24 "$2"
CERTS="$("$APKSIGNER" verify --min-sdk-version 28 --print-certs "$2")"
[[ "$CERTS" == *"$NEW_CERT"* ]] || { echo "The APK isn't signed with the new key"; exit 1; }
echo "Signed $2"
