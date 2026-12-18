#!/usr/bin/env bash
# Gera o vídeo de splash da NavalhIA (dark + violeta/dourado), vertical, leve (<1MB).
# Uso: bash scripts/media/make-loading-intro.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOGO="$ROOT/public/navalhia-logo-header.png"
OUT_MP4="$ROOT/public/loading-intro.mp4"
OUT_WEBM="$ROOT/public/loading-intro.webm"
POSTER="$ROOT/public/loading-intro-poster.jpg"
W=1080; H=1920; DUR=4; FPS=30
FONT="/usr/share/fonts/truetype/sand-box/google/Sen/Sen-VariableFont_wght.ttf"

# Estética: fundo quase preto com brilho violeta radial suave (respira),
# logo com fade-in, underline dourado que cresce, tagline, vinheta e fade-out.
# O brilho radial sai de um box violeta borrado (gblur) sobreposto em "screen".
FILTER="
color=c=0x070709:s=${W}x${H}:d=${DUR}:r=${FPS}[bg];
color=c=0x070709:s=${W}x${H}:d=${DUR}:r=${FPS}[glowbase];
[glowbase]drawbox=x=(iw-520)/2:y=(ih-520)/2-60:w=520:h=520:color=0x6D28D9@1.0:t=fill,gblur=sigma=180[glow];
[bg][glow]blend=all_mode=screen:all_opacity=0.55[base];
[0:v]format=rgba,scale=760:-1[logo];
[base][logo]overlay=x=(W-w)/2:y=(H-h)/2-70:format=auto,
  fade=t=in:st=0:d=0.7,
  drawbox=x=(iw-300)/2:y=(ih/2+110):w='min(300,300*(t-0.7)/0.8)':h=3:color=0xD4AF37@0.95:t=fill:enable='gte(t,0.7)',
  drawtext=fontfile='${FONT}':text='inteligência que atende por você':fontcolor=0xC9B6F2@0.80:fontsize=33:x=(w-text_w)/2:y=(h/2+150):alpha='if(lt(t,1.3),0,min(0.8,(t-1.3)/0.6))',
  vignette=PI/4.2,
  fade=t=out:st=3.5:d=0.5,
  format=yuv420p[v]
"

echo "[make-loading-intro] MP4..."
ffmpeg -y -loglevel error -i "$LOGO" -filter_complex "$FILTER" -map "[v]" \
  -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 30 -preset slow -movflags +faststart -an "$OUT_MP4"

echo "[make-loading-intro] WebM..."
ffmpeg -y -loglevel error -i "$LOGO" -filter_complex "$FILTER" -map "[v]" \
  -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -an "$OUT_WEBM"

echo "[make-loading-intro] Poster..."
ffmpeg -y -loglevel error -ss 2 -i "$OUT_MP4" -frames:v 1 -q:v 4 "$POSTER"

ls -lh "$OUT_MP4" "$OUT_WEBM" "$POSTER"
