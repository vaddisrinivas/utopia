#!/usr/bin/env bash
# Brand SVGs and every icon, deterministic (rsvg-convert + magick). Usage: scripts/brand-assets.sh
# One definition of the emblem and the script wordmark (docs/guide/brand-assets.md); outputs are not hand-edited.
set -euo pipefail
cd "$(dirname "$0")/.."; B=assets/brand; mkdir -p $B; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
EMB='<path d="M148 540A364 380 0 0 1 876 540"/><circle cx="621" cy="405" r="70"/><path d="M330 535C285 520 290 460 340 455 340 395 420 375 450 405 505 400 530 480 490 525 470 545 430 545 405 530 380 545 350 545 330 535ZM398 530V635M425 530V635"/><path d="M250 650A262 55 0 0 1 774 650 262 55 0 0 1 250 650ZM250 655C260 720 330 790 390 805 430 850 480 880 512 892 560 870 620 810 650 790 720 780 770 700 774 655"/>'
WM='<path d="M4 4C3 22 8 31 15 30C22 29 24 16 25 5C25 18 26 29 32 29"/><path d="M40 3C39 16 38 26 42 29C45 31 48 28 50 25M34 15H48"/><path d="M58 17C51 17 50 31 58 30C66 30 66 18 58 17C62 15 66 17 70 17"/><path d="M76 17L74 42M75 26C79 15 90 17 88 25C86 32 78 32 75 27"/><path d="M96 18C95 24 94 30 98 29C100 28 101 27 103 25M96 9H96.01"/><path d="M118 20C108 14 102 26 108 30C113 32 117 26 118 19C118 25 118 29 123 28"/>'
NIGHT='<radialGradient id="n" cx=".5" cy=".38" r=".75"><stop offset="0" stop-color="#3a2f86"/><stop offset=".55" stop-color="#1b1747"/><stop offset="1" stop-color="#0b0f17"/></radialGradient>'
GLOW='<filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur in="SourceGraphic" stdDeviation="STD" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
# svg <viewBox> <stroke> <bg|none> <glow-std> <body>
svg() { local g=${GLOW/STD/$4}; local bg=""; [ "$3" != none ] && bg="<rect x=\"-5000\" y=\"-5000\" width=\"10000\" height=\"10000\" fill=\"url(#n)\"/>"
  echo "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"$1\"><defs>$NIGHT$g</defs>$bg<g fill=\"none\" stroke=\"$2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" filter=\"url(#g)\">$5</g></svg>"; }
mark() { echo "<g stroke-width=\"$1\">$EMB</g>"; }
word() { echo "<g stroke-width=\"$1\" transform=\"$2\">$WM</g>"; }
D=#d9d2ff; L=#2a2466
svg "120 140 784 780" $D none 6 "$(mark 20)" > $B/logo-mark.svg
svg "120 140 784 780" $L none 0 "$(mark 20)" > $B/logo-mark-light.svg
svg "0 0 130 46" $D none 1.2 "$(word 2.4 '')" > $B/wordmark.svg
svg "0 0 130 46" $L none 0 "$(word 2.4 '')" > $B/wordmark-light.svg
LK="$(mark 16)$(word 4 'translate(215 960) scale(4.4)')"
svg "100 140 824 1080" $D night 7 "$LK" > $B/logo.svg
svg "100 140 824 1080" $L none 0 "$LK" > $B/logo-light.svg
# About page: transparent lockups (indigo for light theme, light strokes for dark theme) whose wordmark writes itself once (plays inside <img>; where CSS animation is off it shows the finished drawing)
mkdir -p public/brand; WW=$(echo "$WM" | awk 'BEGIN{RS="<path ";i=0}NR>1{sub(/\/>.*/,"");printf "<path pathLength=\"1\" style=\"animation-delay:%.2fs\" %s/>",0.3+i*0.35,$0;i++}')
write() { svg "100 140 824 1080" $1 none $2 "$LK" | sed -e "s|<g stroke-width=\"4\" transform=\"translate(215 960) scale(4.4)\">.*</g></g></svg>|<g class=\"w\" stroke-width=\"4\" transform=\"translate(215 960) scale(4.4)\">$WW</g></g></svg>|" -e 's|<defs>|<defs><style>.w path{stroke-dasharray:1;animation:wr .32s cubic-bezier(.4,0,.2,1) backwards}@keyframes wr{from{stroke-dashoffset:1;opacity:0}}</style>|'; }
write "#3b3a9e" 0 > public/brand/logo-write.svg
write $D 7 > public/brand/logo-write-dark.svg
r() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }
# app icon: emblem on the night gradient, glowing strokes, centred in a square
sq() { svg "$1" $D night "$2" "$3"; }
sq "-40 -40 1104 1104" 9 "<g transform=\"translate(0 -20)\">$(mark 30)</g>" > $T/icon.svg
r $T/icon.svg 1024 assets/icon.png; magick assets/icon.png -alpha off assets/icon.png
rsvg-convert -w 432 -h 432 <(svg "-190 -190 1404 1404" $D none 9 "<g transform=\"translate(0 -20)\">$(mark 30)</g>") -o assets/android-icon-foreground.png
rsvg-convert -w 432 -h 432 <(svg "0 0 1 1" $D night 0 "") -o assets/android-icon-background.png
rsvg-convert -w 432 -h 432 <(svg "-190 -190 1404 1404" "#fff" none 0 "<g transform=\"translate(0 -20)\">$(mark 30)</g>") -o $T/m.png
magick -size 432x432 xc:white $T/m.png -alpha extract -compose CopyOpacity -composite assets/android-icon-monochrome.png 2>/dev/null || cp $T/m.png assets/android-icon-monochrome.png
# notifications: Android draws only the shape, small, so without the launcher's margin
magick assets/android-icon-monochrome.png -trim +repage -resize 88x88 -background none -gravity center -extent 96x96 PNG32:assets/notification-icon.png
# native splash: static lockup on the night gradient
rsvg-convert -w 1024 -h 1024 <(svg "-160 -60 1344 1344" $D night 7 "<g>$(mark 16)</g>$(word 4 'translate(215 960) scale(4.4)')") -o assets/splash-icon.png
# favicon: arc + island only, thick strokes, reads at 16 px
FAV='<path d="M170 560H854C820 760 670 880 512 960 354 880 204 760 170 560Z" fill="#d9d2ff" stroke-width="40"/><circle cx="700" cy="290" r="125" fill="#d9d2ff" stroke-width="30"/>'
svg "52 100 920 920" $D night 0 "$FAV" > $T/fav.svg
rsvg-convert -w 256 -h 256 --keep-aspect-ratio $T/fav.svg -o $T/fav.png
magick $T/fav.png -resize 48x assets/favicon.png; magick $T/fav.png -resize 32x public/favicon-32.png; magick $T/fav.png -resize 16x public/favicon-16.png
for s in 180 192 512; do magick assets/icon.png -resize ${s}x public/icon-$s.png; done
# maskable: emblem inside the 80% safe zone
rsvg-convert -w 512 -h 512 <(svg "-190 -190 1404 1404" $D night 9 "<g transform=\"translate(0 -20)\">$(mark 30)</g>") -o public/icon-512-maskable.png
magick assets/icon.png -resize 128x PNG32:desktop/tauri/icons/128x128.png; magick assets/icon.png -resize 256x PNG32:desktop/tauri/icons/128x128@2x.png
magick assets/icon.png -resize 32x PNG32:desktop/tauri/icons/32x32.png; magick assets/icon.png PNG32:desktop/tauri/icons/icon.png # Tauri takes RGBA only
magick assets/icon.png -define icon:auto-resize=256,128,64,48,32,16 desktop/tauri/icons/icon.ico
