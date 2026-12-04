#!/usr/bin/env bash
set -euo pipefail

REPO="gh/tails1154/nexura"
FILES=(launcher.svg index.html client.js styles.css endpoints.txt)

for file in "${FILES[@]}"; do
	for ref in "" "@main"; do
		path="https://purge.jsdelivr.net/${REPO}${ref}/${file}"
		echo "Purging ${REPO}${ref}/${file}"
		curl --fail --silent --show-error "$path"
		echo
	done
done

echo "Nexura jsDelivr assets purged."
