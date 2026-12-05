#!/usr/bin/env bash
# Voz IA (Piper, código abierto) para cada frase del video. Imprime los audios en base64.
set -eu
mkdir -p voces && cd voces
for v in es_MX-claude-high es_AR-daniela-high; do
  L=${v%%-*}; LANGDIR=${L%%_*}
  NAME=${v#*-}; SPK=${NAME%-*}; Q=${NAME##*-}
  for ext in onnx onnx.json; do
    curl -sfL -o "$v.$ext" "https://huggingface.co/rhasspy/piper-voices/resolve/main/$LANGDIR/$L/$SPK/$Q/$v.$ext"
  done
done
ls -la
i=0
while IFS= read -r line <&3; do
  [ -z "$line" ] && continue
  i=$((i+1))
  for v in es_MX-claude-high es_AR-daniela-high; do
    echo "$line" | python3 -m piper -m "$v.onnx" -f "l${i}-${v}.wav" --length-scale 0.92 --sentence-silence 0.1 2>/dev/null \
      || echo "$line" | piper --model "$v.onnx" --output_file "l${i}-${v}.wav" --length_scale 0.92
    ffmpeg -nostdin -loglevel error -y -i "l${i}-${v}.wav" -c:a libmp3lame -b:a 128k "l${i}-${v}.mp3"
    echo "DUR l${i}-${v} $(ffprobe -v error -show_entries format=duration -of csv=p=0 "l${i}-${v}.mp3")"
    base64 -w0 "l${i}-${v}.mp3" | fold -w 40000 | sed "s/^/AUD l${i}-${v} /"
  done
done 3< ../guion.txt
