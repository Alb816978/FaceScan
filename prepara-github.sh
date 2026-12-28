#!/bin/sh
# Versione per GitHub Pages: pagine qui, server su Higgsfield. $1 = indirizzo del sito, $2 = server
set -e
S="${2:-https://la-mia-sagoma.higgsfield.app}"
./prepara.sh
sed -i "s#\"/api/#\"$S/api/#g" dist/amici.js dist/web.js
sed -i "s#fetch(\"/api/#fetch(\"$S/api/#g" dist/sw.js
sed -i "s#https://faceday.pages.dev/#$1#g" dist/index.html
# il pannello resta sul server: qui solo un rimando
printf '<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=%s/admin"><title>FaceDay</title>' "$S" > dist/admin.html
touch dist/.nojekyll
