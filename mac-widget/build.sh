#!/bin/bash
# Builds the macOS widget and its reload helper into mac-widget/out, where electron-builder picks them up.
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(node -p "require('../package.json').version")
rm -rf out
xcodebuild -quiet -project TexoWidget.xcodeproj -alltargets -configuration Release \
  MARKETING_VERSION="$VERSION" SYMROOT="$PWD/out/build" OBJROOT="$PWD/out/obj" build
mv out/build/Release/TexoWidget.appex out/build/Release/texo-widget-reload out/
rm -rf out/build out/obj
# Asks for Touch ID or the Mac's password, for the app lock
swiftc -O -target arm64-apple-macos13.0 OwnerCheck/main.swift -o out/texo-owner-check
