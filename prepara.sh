#!/bin/sh
# Mette in dist solo i file del sito, senza il codice del server.
set -e
rm -rf dist
mkdir dist
cp *.html *.js *.wasm *.task *.webmanifest *.ics *.png *.jpg *.woff2 font-licenze.txt LICENSE-MediaPipe.txt dist/
sed -i "s/la-mia-sagoma.higgsfield.app/faceday.pages.dev/g" dist/index.html
