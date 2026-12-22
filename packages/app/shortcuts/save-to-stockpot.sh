# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 The stockpot authors

# Saves the text on standard input as a note. The Quick Action runs this copy; edit
# packages/app/shortcuts/save-to-stockpot.sh and rebuild instead of changing it in Automator.

service='stockpot Quick Action'

# Messages never hold the captured text or the token: arguments are visible to other processes.
notify() {
	osascript -e 'on run {heading, message}' \
		-e 'display notification message with title heading' \
		-e 'end run' "$1" "$2" >/dev/null 2>&1
}

# Automator shows an alert for a failed action, which still appears when notifications are off.
fail() {
	notify "$1" "$2"
	printf '%s. %s\n' "$1" "$2" >&2
	exit 1
}

pair='Pair it with a new device token from Settings › Devices.'

# The Keychain item's account is the server address and its password is the device token.
origin=$(security find-generic-password -s "$service" 2>/dev/null |
	sed -n 's/^ *"acct"<blob>="\(.*\)"$/\1/p')

token=$(security find-generic-password -s "$service" -a "$origin" -w 2>/dev/null)

if [ -z "$origin" ] || [ -z "$token" ]; then
	fail 'This Mac is not paired' "$pair"
fi

# Plain HTTP would show the token to the network, so it is only for a server on this Mac.
if ! printf '%s\n' "$origin" |
	grep -Eqx 'https://([A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?|http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?'; then
	fail 'The server address is not valid' 'Use its https address without a path.'
fi

if ! printf '%s\n' "$token" | grep -Eqx 'sp1_[A-Za-z0-9_-]+'; then
	fail 'The device token is not valid' "$pair"
fi

# The note's limits in packages/app/src/features/notes/schemas.ts, counted in UTF-16 units.
body=$(osascript -l JavaScript -e "$(
	cat <<'JAVASCRIPT'
ObjC.import('Foundation')

function run() {
	const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
	const input = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)
	const content = input.js.trim()
	const text = content.slice(0, 1000).replace(/[\uD800-\uDBFF]$/, '')
	const context = content.slice(text.length).trim()

	if (text === '') {
		return 'empty'
	}

	return context.length > 4000 ? 'long' : JSON.stringify({ text, context, source: 'shortcut' })
}
JAVASCRIPT
)" 2>/dev/null)

case "$body" in
'{'*) ;;
empty) fail 'Not saved' 'Select some text first.' ;;
long) fail 'Not saved' 'Too long for one note. Select up to 5,000 characters.' ;;
*) fail 'Not saved' 'The selection could not be read.' ;;
esac

# A proxy would read plain HTTP, so a server on this Mac is always reached directly.
case "$origin" in
http:*) set -- --noproxy '*' ;;
*) set -- ;;
esac

# The token and the note go to curl through file descriptors, never through its arguments.
status=$(printf '%s' "$body" | curl --disable "$@" --silent --output /dev/null \
	--write-out '%{http_code}' --connect-timeout 5 --max-time 15 \
	--header 'Content-Type: application/json' --header @/dev/fd/3 \
	--data-binary @- "$origin/api/notes" 3<<HEADER
Authorization: Bearer $token
HEADER
)

case "$status" in
201) notify 'Saved to stockpot' 'Find it on the Notes tab.' ;;
200) notify 'Saved to stockpot' 'Added to the note you saved earlier.' ;;
401) fail 'This Mac is signed out' "$pair" ;;
000) fail 'Can’t reach your server' 'The text may not be saved. Check the connection and try again.' ;;
429) fail 'Not saved' 'Too many requests. Try again in a minute.' ;;
*) fail 'Not saved' "The server answered with status $status." ;;
esac
