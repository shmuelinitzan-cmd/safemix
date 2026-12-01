#!/bin/sh
# Formats the one file Claude just edited or wrote, using Prettier.
file=$(jq -r '.tool_input.file_path // empty')
case "$file" in
  "$CLAUDE_PROJECT_DIR"/*) ;;
  *) exit 0 ;;
esac
"$CLAUDE_PROJECT_DIR/node_modules/.bin/prettier" --write --ignore-unknown --log-level warn "$file" 1>&2 && exit 0
echo "Prettier could not format $file. The edit is saved but unformatted (usually a syntax error)." >&2
exit 2
