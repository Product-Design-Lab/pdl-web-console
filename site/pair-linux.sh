#!/usr/bin/env bash
# Pair a Bluetooth device on Linux when the desktop shows no passkey box (a browser cannot type a passkey).
# Needs only BlueZ (bluetoothctl). Pair once; the web console then connects without asking.
#
#   bash pair-linux.sh              list the devices nearby as they are found, choose one, pair
#   bash pair-linux.sh AA:BB:...    pair the device with this address
#   bash pair-linux.sh services     choose a device and list its services, to copy the UUID of its console service
#                                   (with an address after it: that device). It pairs only if the device asks for it.
# The script asks for the passkey itself, when the device asks for it; nobody types it anywhere else.
set -u

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }
ask() { local a; read -r -p "$1" a </dev/tty || exit 1; printf '%s' "$a"; }
secret() {  # like ask, but shows * for each character typed
  local a="" c
  printf '%s' "$1" >/dev/tty
  while IFS= read -r -s -n1 c </dev/tty || exit 1; do
    case $c in
      "") break ;;                                    # Enter
      $'\177'|$'\b') [ -n "$a" ] && { a=${a%?}; printf '\b \b' >/dev/tty; } ;;
      *) a+=$c; printf '*' >/dev/tty ;;
    esac
  done
  printf '\n' >/dev/tty; printf '%s' "$a"
}

# At the end, however it ended: Enter or Esc closes the terminal this was started from; any other key keeps it open
closing() {
  local st=$1 k more
  [ "$st" = 130 ] && return                       # Ctrl+C: just stop
  { [ -t 1 ] && : </dev/tty; } 2>/dev/null || return
  printf 'Press Enter to close the terminal.' >/dev/tty
  IFS= read -r -s -n1 k </dev/tty || return
  if [ "$k" = $'\e' ]; then more=""; IFS= read -r -s -t 0.05 -n8 more </dev/tty; [ -z "$more" ] || k=x; fi   # an arrow key, not Esc
  printf '\n' >/dev/tty
  case $k in ""|$'\e') ;; *) return ;; esac
  # only the shell the terminal window started (it leads its session), never a wrapper such as npm or sh -c
  [ "$(ps -o sid= -p "$PPID" 2>/dev/null | tr -d ' ')" = "$PPID" ] || return
  case $(ps -o comm= -p "$PPID" 2>/dev/null) in
    bash|zsh|fish|sh|dash|ksh|-bash|-zsh) kill -HUP "$PPID" 2>/dev/null ;;
  esac
}
trap 'closing $?' EXIT

# Progress: one line per stage. While a stage runs it has a spinner and its time so far; when it ends, a mark and
# the time it took, and the line stays. Without a terminal (output to a file) the stages are plain lines.
fancy=0; [ -t 1 ] && fancy=1
if [ "$(locale charmap 2>/dev/null)" = UTF-8 ]; then frames=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏) ok="✓" bad="✗"; else frames=('|' '/' '-' '\') ok="ok" bad="x"; fi
stage="" stage_t=0 spin_i=0
now_us() { local t=${EPOCHREALTIME:-}; if [ -n "$t" ]; then printf '%s' "${t//[.,]/}"; else printf '%s' $((SECONDS * 1000000)); fi; }
took() { local d=$(( ($(now_us) - $1) / 100000 )); printf '%d.%d s' $((d / 10)) $((d % 10)); }
start_t=$(now_us)
stage() { stage_end; stage=$1 stage_t=$(now_us); [ $fancy = 1 ] || say "$1…"; tick; }
tick() {  # draw the spinner line again
  [ $fancy = 1 ] && [ -n "$stage" ] || return 0
  spin_i=$(( (spin_i + 1) % ${#frames[@]} ))
  printf '\r\e[K%s %s…  %s' "${frames[spin_i]}" "$stage" "$(took "$stage_t")"
}
stage_end() {  # $1: the mark, ok unless given
  [ -n "$stage" ] || return 0
  if [ $fancy = 1 ]; then printf '\r\e[K%s %s  %s\n' "${1:-$ok}" "$stage" "$(took "$stage_t")"; else say "${1:-$ok} $stage ($(took "$stage_t"))"; fi
  stage=""
}
tty_saved=$(stty -g </dev/tty 2>/dev/null) || tty_saved=""   # put back however this ends
hush() { [ $fancy = 1 ] && [ -n "$stage" ] && printf '\r\e[K'; return 0; }   # clear the spinner line before a question

command -v bluetoothctl >/dev/null || die "bluetoothctl is missing. Install BlueZ (Ubuntu/Debian: sudo apt install bluez) and try again."
show=$(timeout 10 bluetoothctl show 2>&1) || true
case "$show" in
  *"No default controller"*|"") die "No Bluetooth adapter was found. Check that Bluetooth is on (systemctl status bluetooth)." ;;
esac
if ! grep -q "Powered: yes" <<<"$show"; then
  say "Turning Bluetooth on…"; timeout 10 bluetoothctl power on >/dev/null 2>&1 || die "Bluetooth could not be turned on. Check that it is not blocked (rfkill list)."
fi

mode=pair; [ "${1:-}" = services ] && { mode=services; shift; }
addr=${1:-}
if [ -n "$addr" ]; then
  [[ "$addr" =~ ^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$ ]] || die "That is not a Bluetooth address (like AA:BB:CC:DD:EE:FF)."
  addr=${addr^^}
fi

# One bluetoothctl stays open for the whole run: it scans, lists the devices, pairs and answers the questions
# It ignores the hangup sent when the terminal window is closed: the script, not the hangup, makes it stop (see bt_stop).
coproc BT { trap '' HUP; exec bluetoothctl 2>&1; }
bt_in=${BT[0]} bt_out=${BT[1]}   # copies: bash clears BT as soon as bluetoothctl has ended
send() { printf '%s\n' "$1" 2>/dev/null >&"$bt_out"; }
# bluetoothctl is this computer's pairing agent while it runs, so BlueZ may be waiting on it for an answer (the browser
# can start a pairing too). If it vanishes without answering, bluetoothd 5.85 crashes and Bluetooth restarts. So it never
# just ends: any open question gets an answer that declines it (an empty line), the agent is switched off, then it quits.
bt_stop() {
  local pid=${BT_PID:-} i   # a copy: bash clears BT_PID as soon as bluetoothctl has ended
  [ -n "$pid" ] || return 0
  send ""; send "agent off"; send "quit"
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do kill -0 "$pid" 2>/dev/null || return 0; sleep 0.1; done
  kill "$pid" 2>/dev/null; return 0
}
# The services list connects to the device; it lets go again at the end, so that the browser can find the device
opened=0
leave() {
  [ "$opened" = 1 ] || return 0
  opened=0; send ""; fresh=""; send "disconnect $addr"
  local t=$((SECONDS + 3)); while [ $SECONDS -lt $t ] && ! grep -qiE "disconnected|disconnection|Connected: no|Failed" <<<"$fresh"; do pump 0.1 || break; done
}
cleanup() {
  local st=$?
  [ $fancy = 1 ] && [ -n "$stage" ] && printf '\n' 
  [ -n "$tty_saved" ] && stty "$tty_saved" </dev/tty 2>/dev/null
  printf '\e[?25h'
  leave
  bt_stop
  closing "$st"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
send "agent KeyboardDisplay"; send "default-agent"; send "scan on"

# What bluetoothctl prints. seen: everything; fresh: since the last answer (a prompt can come in two pieces);
# here: every address BlueZ knows now; addrs/names: the named ones, for the list
seen="" fresh="" partial="" changed=0
declare -A here=() asked=()  # asked: addresses whose name was looked up (BlueZ sends no [NEW] for a device it already knows)
addrs=() names=() listing=0
put() {  # address, name; a device with no name is shown under its address, so it is left out
  local i n=${2//[[:cntrl:]]/}   # a name is printed to the terminal: no control characters
  set -- "$1" "$n"
  [ -n "$2" ] && [ "$2" != "${1//:/-}" ] || return
  for i in "${!addrs[@]}"; do
    if [ "${addrs[i]}" = "$1" ]; then [ "${names[i]}" = "$2" ] || { names[i]=$2; changed=1; }; return; fi
  done
  addrs+=("$1"); names+=("$2"); changed=1
}
drop() {
  local i a=() n=()
  for i in "${!addrs[@]}"; do [ "${addrs[i]}" = "$1" ] || { a+=("${addrs[i]}"); n+=("${names[i]}"); }; done
  [ ${#a[@]} = ${#addrs[@]} ] || changed=1
  addrs=("${a[@]}"); names=("${n[@]}")
}
note() {  # one line: "[NEW] Device AA:.. Name", "[CHG] Device AA:.. Name: X", "[DEL] Device AA:.. Name"
  [ $listing = 0 ] || return   # the list on screen is the services now
  local re='\[(NEW|CHG|DEL)\] Device (([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2})( (.*))?$'
  [[ $1 =~ $re ]] || return
  local kind=${BASH_REMATCH[1]} a=${BASH_REMATCH[2]^^} rest=${BASH_REMATCH[5]}
  case $kind in
    NEW) here[$a]=1; asked[$a]=1; put "$a" "$rest" ;;
    CHG) here[$a]=1
      if [[ $rest =~ ^(Name|Alias):\ (.*)$ ]]; then put "$a" "${BASH_REMATCH[2]}"
      elif [ -z "${asked[$a]:-}" ]; then asked[$a]=1; put "$a" "$(known_name "$a")"; fi ;;
    DEL) unset "here[$a]"; drop "$a" ;;
  esac
}
known_name() { timeout 5 bluetoothctl info "$1" 2>/dev/null | sed -n 's/^[[:space:]]*Name: //p' | head -n1; }
# A connected device stops advertising, so the scan never finds it: list the connected ones first
while read -r _ a n; do
  [[ $a =~ ^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$ ]] || continue
  timeout 5 bluetoothctl info "$a" 2>/dev/null | grep -q '^[[:space:]]*Connected: yes' || continue
  a=${a^^}; here[$a]=1; asked[$a]=1; put "$a" "$n"
done < <(timeout 10 bluetoothctl devices 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g')
pump() {  # take what bluetoothctl printed within $1 seconds; fails once bluetoothctl has ended
  local chunk="" line
  IFS= read -r -t "$1" -d '' chunk 2>/dev/null <&"$bt_in"   # a prompt has no newline: take what has arrived
  if [ -z "$chunk" ]; then [ -n "${BT_PID:-}" ] && kill -0 "$BT_PID" 2>/dev/null; return; fi
  chunk=$(printf '%s' "$chunk" | sed 's/\x1b\[[0-9;?]*[A-Za-z]//g' | tr -d '\001\002\r'; printf x); chunk=${chunk%x}
  seen+=$chunk; fresh+=$chunk; partial+=$chunk
  while [[ $partial == *$'\n'* ]]; do line=${partial%%$'\n'*}; partial=${partial#*$'\n'}; note "$line"; done
  return 0
}

# The list: devices appear as they are found; arrows (or j/k) move, Enter picks, q stops
sel=0 sel_a="" drawn=0 title="Choose the device: ↑ ↓ and Enter, q to stop. Still looking…" footer=""   # sel_a: the highlighted device, so the highlight follows it when the list changes
draw() {
  local h w n=${#addrs[@]} top=0 i row room out=""
  if [ -n "$sel_a" ]; then for i in "${!addrs[@]}"; do [ "${addrs[i]}" = "$sel_a" ] && sel=$i; done; fi
  h=$(tput lines 2>/dev/null || echo 24); w=$(tput cols 2>/dev/null || echo 80)
  h=$((h - 4)); [ $h -lt 3 ] && h=3
  [ $sel -ge $n ] && sel=$((n > 0 ? n - 1 : 0))
  sel_a=${addrs[sel]:-}
  [ $sel -ge $h ] && top=$((sel - h + 1))
  [ $drawn -gt 0 ] && out+=$'\e['"$drawn"'A'
  out+=$'\r\e[J'; drawn=1
  if [ $n = 0 ]; then
    out+="Looking for devices. Keep the device on and close to the computer. q to stop."$'\n'
  else
    out+="${title:0:w-1}"$'\n'
    for ((i = top; i < n && i < top + h; i++)); do
      row="${names[i]}"; room=$((w - ${#addrs[i]} - 8)); [ $room -lt 2 ] && room=2; [ ${#row} -gt $room ] && row="${row:0:room - 1}…"
      row=$(printf '%s  %s' "$row" "${addrs[i]}")
      if [ $i = $sel ]; then out+=$'\e[7m'"> $row "$'\e[0m\n'; else out+="  $row"$'\n'; fi
      drawn=$((drawn + 1))
    done
    [ -z "$footer" ] || { out+="${footer:0:w-1}"$'\n'; drawn=$((drawn + 1)); }
  fi
  printf '%s' "$out"
}
# To the clipboard with the desktop's own tool, when there is one; fails when there is none
copy() {
  if [ -n "${WAYLAND_DISPLAY:-}" ] && command -v wl-copy >/dev/null; then printf '%s' "$1" | wl-copy >/dev/null 2>&1
  elif [ -n "${DISPLAY:-}" ] && command -v xclip >/dev/null; then printf '%s' "$1" | xclip -selection clipboard >/dev/null 2>&1
  elif [ -n "${DISPLAY:-}" ] && command -v xsel >/dev/null; then printf '%s' "$1" | xsel -ib >/dev/null 2>&1
  else return 1; fi
}
chosen=""
pick() {
  local k k2
  stty -echo -icanon </dev/tty
  printf '\e[?25l'; draw
  while :; do
    pump 0.05 || die "bluetoothctl stopped. Run this again."
    [ $changed = 1 ] && { changed=0; draw; }
    IFS= read -r -n1 -t 0.1 k </dev/tty || continue
    case $k in
      $'\e') k2=""; IFS= read -r -n2 -t 0.05 k2 </dev/tty
             case $k2 in '[A') [ $sel -gt 0 ] && sel=$((sel - 1)) ;; '[B') sel=$((sel + 1)) ;; *) continue ;; esac; sel_a=""; draw ;;
      k) [ $sel -gt 0 ] && sel=$((sel - 1)); sel_a=""; draw ;;
      j) sel=$((sel + 1)); sel_a=""; draw ;;
      q|Q) [ $listing = 1 ] && break   # the services stay on screen
             printf '\e[%sA\r\e[J' "$drawn"
             if [ $mode = pair ]; then say "Stopped. Nothing was paired."; else say "Stopped."; fi; exit 0 ;;
      '') [ ${#addrs[@]} -gt 0 ] || continue
          draw; [ $listing = 1 ] || break; chosen=${addrs[sel]}
          if copy "$chosen"; then footer="Copied $chosen. Paste it into the web console."; else footer="Select the UUID with the mouse and copy it with Ctrl+Shift+C."; fi
          draw ;;   # draw: sel is the highlighted device's row now
    esac
  done
  [ $listing = 1 ] || printf '\e[%sA\r\e[J' "$drawn"
  printf '\e[?25h'; stty "$tty_saved" </dev/tty
  [ $listing = 0 ] || return 0
  addr=${addrs[sel]}; say "${names[sel]} ($addr)"
}

if [ -z "$addr" ]; then pick; fi

# An old pairing that the device no longer has is the usual reason a paired device stops answering
if [ $mode = pair ] && timeout 10 bluetoothctl info "$addr" 2>/dev/null | grep -q "Paired: yes"; then
  again=$(ask "This computer is already paired with $addr. Remove that pairing and pair again? [y/N] ")
  [[ "$again" =~ ^[Yy] ]] || { say "Left as it is. If the console cannot connect, run this again and answer y."; exit 0; }
  stage "Removing the old pairing"
  timeout 10 bluetoothctl remove "$addr" >/dev/null 2>&1
  stage_end
  unset "here[$addr]"   # wait until the scan finds it again
fi

# While it waits for an answer, bluetoothctl prints its question again after every other line it shows, so a question
# is answered once: when its "Request ..." line comes (or, if this bluetoothctl prints none, the first time it is asked)
# The device may be busy: the browser (or another app) has a link to it, or has a pairing of its own running. Two
# pairings at once both stall, so this one clears the way first: it closes that link, or stops that pairing and asks again.
connected() { timeout 5 bluetoothctl info "$1" 2>/dev/null | grep -q '^[[:space:]]*Connected: yes'; }
settle() {  # wait up to $1 seconds while the device is still connected
  local t=$((SECONDS + $1)); while [ $SECONDS -lt $t ] && connected "$addr"; do pump 0.2 || break; tick; done
}
# What the device or BlueZ asks while it pairs, answered by the person
questions() {
  if grep -q "Request \(passkey\|confirmation\)" <<<"$fresh"; then answered=0; fi
  if [ $answered = 0 ] && grep -q "Enter passkey.*:" <<<"$fresh"; then
    fresh="" answered=1; stage_end
    while key=$(secret "Passkey for the device (digits): "); ! [[ $key =~ ^[0-9]{1,6}$ ]]; do say "Digits only, up to 6."; done
    send "$key"
    stage "Waiting for the device to accept the passkey"
  elif [ $answered = 0 ] && p=$(grep -o "Confirm passkey [0-9]\{6\}" <<<"$fresh"); then
    fresh="" answered=1; stage_end; a=$(ask "Does the device show ${p##* }? [y/n] ")
    if [[ $a =~ ^[Yy] ]]; then send "yes"; else send "no"; fi   # bluetoothctl takes only yes or no; anything else cancels
    stage "Waiting for the device to accept"
  elif p=$(grep -o "Passkey: [0-9]\{6\}" <<<"$fresh"); then
    fresh="" answered=1; hush; say "Type ${p##* } on the device."   # the person is busy with the device: no "no answer yet"
  elif grep -qE "(Authorize service|Request authorization).*:" <<<"$fresh"; then
    # only while this device is being paired, and never for another device named in the question
    if [ $pairing = 1 ] && ! grep -E "(Authorize service|Request authorization)" <<<"$fresh" | grep -oE "([0-9A-F]{2}:){5}[0-9A-F]{2}" | grep -qv "^$addr$"; then send "yes"; else send "no"; fi
    fresh=""
  fi
}
wait=${PAIR_LINUX_WAIT:-60}   # seconds to wait for the device; the tests make it short
pairing=0 result=1 deadline=$((SECONDS + wait)) answered=0 checked=0 restarted=0 hinted=0

# The services of the device. One that can both send and receive may be the console: it is marked and comes first in the list.
marker() {  # wait for the answers to everything sent so far: "version" is answered last
  send "version"
  local t=$((SECONDS + 8)); while [ $SECONDS -lt $t ] && ! grep -qE "Version [0-9]" <<<"$fresh"; do pump 0.1 || break; tick; done
}
services() {
  local tries=0 line kind="" path="" of="" i u n first=() rest=()
  pairing=1
  if ! connected "$addr"; then
    stage "Looking for $addr"
    while [ -z "${here[$addr]:-}" ] && [ $SECONDS -lt $deadline ]; do pump 0.1 || break; tick; done
    [ -n "${here[$addr]:-}" ] || { stage_end "$bad"; die "The device was not found. Switch it on, move it closer and run this again."; }
    opened=1; stage "Connecting"; seen="" fresh=""; send "connect $addr"; deadline=$((SECONDS + wait))
    until grep -qE "Connection successful|Device $addr ServicesResolved: yes" <<<"$seen"; do
      [ $SECONDS -lt $deadline ] && pump 0.1 || { stage_end "$bad"; die "No answer from the device. Switch it on, move it closer and run this again."; }
      tick; questions
      if grep -q "Failed to connect" <<<"$seen"; then   # the first try often fails while the scan is still running
        tries=$((tries + 1)); [ $tries -lt 3 ] || { stage_end "$bad"; die "Could not connect. Switch the device on, move it closer and run this again. If it needs pairing, pair it first: run this without \"services\"."; }
        pump 0.5; seen="" fresh=""; send "connect $addr"
      fi
    done
  fi
  stage "Reading its services"; send "scan off"; pump 0.3; listing=1 fresh=""
  send "gatt.list-attributes $addr"; marker
  # each attribute is a heading, then its path, UUID and name, one a line
  local -A uuid=() name=() wr=() nt=(); local order=() chars=()
  while IFS= read -r line; do
    case $line in
      $'\t'/org/bluez/*) path=${line#$'\t'}; [ "$kind" = service ] && order+=("$path"); [ "$kind" = char ] && chars+=("$path") ;;
      $'\t'*) [ "$kind" = service ] || continue; line=${line#$'\t'}
        if [ -z "${uuid[$path]:-}" ]; then uuid[$path]=$line; else name[$path]=${line//[[:cntrl:]]/}; fi ;;
      *"Primary Service"*) kind=service ;; *Characteristic\ \(*|Characteristic) kind=char ;; *Descriptor*|*"Secondary Service"*) kind="" ;;
    esac
  done <<<"$fresh"
  fresh=""; for path in "${chars[@]}"; do send "gatt.attribute-info $path"; done; marker
  while IFS= read -r line; do
    case $line in
      $'\tService: '*) of=${line#*: } ;;
      $'\tFlags: notify'|$'\tFlags: indicate') nt[$of]=1 ;;
      $'\tFlags: write'|$'\tFlags: write-without-response') wr[$of]=1 ;;
    esac
  done <<<"$fresh"
  [ ${#order[@]} -gt 0 ] || { stage_end "$bad"; die "The device shows no services. Run this again."; }
  stage_end
  addrs=() names=() sel=0 sel_a=""
  for path in "${order[@]}"; do
    u=${uuid[$path]} n=${name[$path]:-}
    case $u in
      000018[0-9a-f][0-9a-f]-0000-1000-8000-00805f9b34fb) rest+=("$u $n") ;;   # a standard one: never a console
      8d53dc1d-1db7-4cd3-868b-8a527460aa84|00001530-1212-efde-1523-785feabcd123) rest+=("$u Firmware update") ;;
      *) if [ -n "${wr[$path]:-}" ] && [ -n "${nt[$path]:-}" ]; then first+=("$u $n (console?)"); else rest+=("$u $n"); fi ;;
    esac
  done
  for line in "${first[@]}" "${rest[@]}"; do addrs+=("${line%% *}"); names+=("${line#* }"); done
  if [ $fancy = 1 ]; then
    title="Services: ↑ ↓, Enter copies the UUID, q when done"; pick
    [ -z "$chosen" ] || say "Service UUID: $chosen"
  else
    for i in "${!addrs[@]}"; do say "${addrs[i]}  ${names[i]}"; done
  fi
  leave; bt_stop
}
if [ $mode = services ]; then services; exit 0; fi

[ -n "${here[$addr]:-}" ] || stage "Waiting for $addr to show up"
while [ $SECONDS -lt $deadline ]; do
  if [ $pairing = 0 ] && [ -n "${here[$addr]:-}" ]; then
    if connected "$addr"; then
      stage "Device busy (the browser?): closing its connection"
      send "disconnect $addr"; settle 5
    fi
    pairing=1; deadline=$((SECONDS + wait)); seen="" fresh=""; send "pair $addr"
    stage "Asking the device to pair"
  fi
  pump 0.1 || break
  tick
  if [ $pairing = 1 ] && [ $restarted = 0 ] && grep -q "InProgress" <<<"$seen"; then
    restarted=1
    stage "Device busy (the browser?): stopping its pairing"
    send "cancel-pairing $addr"; send "disconnect $addr"; settle 5; sleep 0.5
    seen="" fresh="" answered=0; send "pair $addr"
    stage "Asking the device to pair again"
  fi
  if [ $hinted = 0 ] && [ $pairing = 1 ] && [ $answered = 0 ] && [ -n "$stage" ] && [ $((SECONDS - deadline + wait)) -gt $((wait / 4)) ]; then
    hinted=1; hush; say "No answer yet. Keep the device on and close, and leave the browser alone until this is done."
  fi
  questions
  [ $pairing = 1 ] || continue
  # Pairing may also be started by someone else, such as the console trying again in the browser: then this agent still
  # answers the passkey, but "pair" here only says it is in progress. So BlueZ is also asked whether the device is paired.
  if grep -qE "Pairing successful|Already paired|AlreadyExists|Device $addr (Paired|Bonded): yes" <<<"$seen"; then result=0; break; fi
  if [ $((SECONDS - checked)) -ge 2 ]; then
    checked=$SECONDS
    timeout 5 bluetoothctl info "$addr" 2>/dev/null | grep -q '^[[:space:]]*Paired: yes' && { result=0; break; }
  fi
  if grep -v "InProgress" <<<"$seen" | grep -qE "Failed to pair|AuthenticationFailed|AuthenticationCanceled|AuthenticationRejected|AuthenticationTimeout"; then result=2; break; fi
done
case $result in 0) stage_end ;; *) stage_end "$bad" ;; esac
send "scan off"
if [ $result = 0 ]; then   # trusted: it may connect again without asking
  stage "Trusting the device"; fresh=""; send "trust $addr"
  t=$((SECONDS + 5)); while [ $SECONDS -lt $t ] && ! grep -qE "trust succeeded|Trusted: yes|Failed to set trusted" <<<"$fresh"; do pump 0.1 || break; tick; done
  if grep -q "Failed to set trusted" <<<"$fresh"; then stage_end "$bad"; else stage_end; fi
fi
bt_stop

case $result in
  0) say "Paired in $(took "$start_t"). Go back to the browser and press Try again." ;;
  2) die "Pairing failed. Check the passkey and run this again. If the device was paired with this computer before, remove that pairing on the device too." ;;
  *) [ $pairing = 1 ] && die "No answer from the device. Switch it on, move it closer and run this again." || die "The device was not found. Switch it on, move it closer and run this again." ;;
esac
