#!/bin/sh
# scripts/next-spec-number.sh — print the next free spec number.
#
# The spec-driven skill says to list specs/ and take the highest number plus
# one. On a branch, specs/ only shows the specs that branch knows about, so two
# branches started from the same main both pick the same number and neither git
# nor a merge notices: the filenames differ, so the two 001s just sit side by
# side. That is how 001 and 002 were allocated twice here.
#
#   scripts/next-spec-number.sh              fetch first, then report
#   scripts/next-spec-number.sh --no-fetch   skip the fetch (offline)
#   scripts/next-spec-number.sh --list       show every number and where it went
#
# The next number comes from every spec path in the whole history of every ref,
# because an abandoned or renamed spec still spent its number. Collisions are
# reported from what the refs hold *now*, so a number this script itself helped
# renumber away from does not get flagged forever.
#
# Caveat worth knowing: it cannot see a branch nobody has pushed. The fetch
# covers the normal case, not a spec a collaborator wrote and has not pushed.

set -eu

fetch=1
list=0
for arg in "$@"; do
	case "$arg" in
		--no-fetch) fetch=0 ;;
		--list) list=1 ;;
		-h|--help) sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
		*) echo "unknown option: $arg" >&2; exit 2 ;;
	esac
done

cd "$(git rev-parse --show-toplevel)"

if [ "$fetch" -eq 1 ] && git remote | grep -q .; then
	git fetch --all --quiet 2>/dev/null ||
		echo "warning: fetch failed; reporting from local refs only" >&2
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

SPEC_RE='^specs/[0-9]{3}-[^/]*\.md$'

# Every number ever used, anywhere in history. This is what the next number is
# based on.
git log --all --name-only --format= -- 'specs/' 2>/dev/null |
	grep -E "$SPEC_RE" | sort -u > "$tmp/ever" || true

# What the refs and the working tree hold right now. This is what a collision
# is judged against.
{
	git for-each-ref --format='%(refname)' refs/heads refs/remotes refs/tags |
	while read -r ref; do
		git ls-tree -r --name-only "$ref" -- specs/ 2>/dev/null || true
	done
	ls specs/ 2>/dev/null | sed 's|^|specs/|' || true
} | grep -E "$SPEC_RE" | sort -u > "$tmp/live" || true

if [ "$list" -eq 1 ]; then
	sed -E 's|^specs/([0-9]{3})-|\1 |' "$tmp/live" | sort -n |
		awk '{n=$1; $1=""; sub(/^ /,"");
		      printf "%s  %s%s\n", n, $0, (n==prev ? "   <-- COLLISION" : "");
		      prev=n}'
	gone=$(comm -23 "$tmp/ever" "$tmp/live" | wc -l)
	[ "$gone" -eq 0 ] ||
		printf '\n(%s spec path(s) exist only in history; their numbers stay spent)\n' "$gone"
	echo
fi

highest=$(sed -E 's|^specs/([0-9]{3}).*|\1|' "$tmp/ever" "$tmp/live" 2>/dev/null |
	sed 's/^0*//' | sort -n | tail -1)
[ -n "${highest:-}" ] || highest=0

# Highest plus one, never the lowest gap. A gap means a spec was abandoned and
# its number stays spent — reusing it makes every "Spec: specs/007-x.md"
# trailer in the history ambiguous. Abandon a spec by setting "Status:
# abandoned" in its header and keeping the file, not by deleting it. Then the
# gap explains itself and nobody has to wonder what 007 was.
printf '%03d\n' $((highest + 1))
