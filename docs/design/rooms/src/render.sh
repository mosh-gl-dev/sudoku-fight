#!/bin/bash
# Renders one PNG per page section, at 1680 wide, with reduced motion: render.sh <html> <out dir> [chrome profile dir] [section ids]
# The fourth argument limits it to some sections, by id, e.g. "tab settings" (the default: all of them).
# The Chrome profile is a throw-away folder: pass one, or a temporary one is made (never inside the repo).
HTML="$1"; OUTD="$2"; PROF="${3:-$(mktemp -d)}"; ONLY=" ${4:-} "
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
# section id : file number-name. The numbers are fixed, so a new section (8, visited) does not rename the older files.
for s in p0:0-update entry:1-entry room:2-room settings:3-settings tab:4-tab voice:5-voice mod:6-moderation game:7-game visited:8-visited; do
  id=${s%%:*}; name=${s##*:}
  [ "$ONLY" != "  " ] && [[ "$ONLY" != *" $id "* ]] && continue
  H=$("$CH" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROF" --window-size=1680,1200 --virtual-time-budget=3000 --dump-dom "file:///$HTML?only=$id&measure&rm" 2>/dev/null | grep -o '<pre id="measure">[^<]*' | sed 's/<pre id="measure">//;s/&quot;/"/g' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).sections['$id']+40))")
  "$CH" --headless=new --disable-gpu --no-first-run --hide-scrollbars --user-data-dir="$PROF" --window-size=1680,$H --virtual-time-budget=2000 --screenshot="$OUTD/rooms-$name.png" "file:///$HTML?only=$id&rm" >/dev/null 2>&1
  echo "rooms-$name.png 1680x$H"
done
