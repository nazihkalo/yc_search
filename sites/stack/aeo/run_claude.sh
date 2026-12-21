#!/bin/zsh
# Re-run the Claude baseline: aeo/run_claude.sh [answers-folder]. One clean `claude -p` per prompt from an empty temp folder,
# web tools only, no MCP servers, no CLAUDE.md. Then: python3 ~/.claude/plugins/marketplaces/jam/skills/openaeo/scripts/score_answers.py sites/stack/aeo
set -e
ROOT=${0:A:h}; OUT=${1:-$ROOT/answers}/claude; mkdir -p "$OUT"
ask() {
  local id=$1 prompt=$2 dir=$(mktemp -d)
  (cd "$dir" && claude -p "$prompt Answer as you would for a user asking this. Search the web if you would normally. End with the URLs you used." \
    --allowedTools "WebSearch WebFetch" --strict-mcp-config --mcp-config '{"mcpServers":{}}' --no-session-persistence < /dev/null > "$OUT/$id.md" 2>/dev/null)
  rm -rf "$dir"; echo "$id done"
}
grep -E "^\| *[pb][0-9]+ *\|" "$ROOT/prompts.md" | while IFS="|" read -r _ id prompt _; do
  ask "${id// /}" "${${prompt## }%% }" &
  while (( $(jobs -r | wc -l) >= 5 )); do sleep 1; done
done; wait
