#!/usr/bin/env bash
# Catat versi di SystemConfig dan kirim notifikasi "versi baru" lewat Apps Script.
# Perlu RELEASE_SECRET dan TT2_VERSION_NAME. Dipakai workflow build-apk.yml.
set -eo pipefail
if [ -z "$RELEASE_SECRET" ]; then
  echo "::warning::Secret TT2_RELEASE_SECRET belum ada; SystemConfig tidak diperbarui otomatis."
  exit 0
fi
URL=$(node -p "require('./app.config.json').apiUrl")
BODY=$(node -e "process.stdout.write(JSON.stringify({fn:'reportApkRelease',args:[{secret:process.env.RELEASE_SECRET,version:process.env.TT2_VERSION_NAME}]}))")
# POST lalu ikuti pengalihan Apps Script (curl berpindah ke GET secara otomatis).
RESULT=$(curl -sSL --max-time 60 -H 'Content-Type: text/plain;charset=utf-8' --data "$BODY" "$URL")
echo "$RESULT"
echo "$RESULT" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{let r;try{r=JSON.parse(d)}catch(e){console.log('::warning::Jawaban Apps Script bukan JSON (sudah dideploy v13?)');process.exit(0)}if(!r.ok||!r.result||!r.result.success){console.log('::warning::Laporan rilis ditolak: '+((r.result&&r.result.message)||r.error));}})"
