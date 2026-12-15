#!/usr/bin/env bash
# Da lanciare a ogni modifica di app.js / styles.css / index.html:
# aggiorna il numero di versione nel service worker e nei link dei file (così i telefoni scaricano subito le novità).
set -e
cd "$(dirname "$0")/.."
N=$(( $(grep -oP "cds-v\K\d+" sw.js) + 1 ))
sed -i "s/const V = 'cds-v[0-9]*';/const V = 'cds-v$N';/" sw.js
sed -i -E "s/(styles\.css|app\.js|servizio\.js)(\?v=[0-9]+)?\"/\1?v=$N\"/g" index.html
sed -i -E "s/'(styles\.css|app\.js|servizio\.js)(\?v=[0-9]+)?'/'\1?v=$N'/g" sw.js
echo "versione $N"
