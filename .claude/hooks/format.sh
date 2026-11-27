#!/bin/sh
# PostToolUse hook: formats the file Claude just edited with Prettier.
# Never fails the turn; unknown file types are ignored.
cd "$CLAUDE_PROJECT_DIR" || exit 0
file=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input?.file_path??"")}catch{}})')
[ -n "$file" ] && [ -f "$file" ] || exit 0
npx --no-install prettier --write --ignore-unknown --log-level silent "$file" >/dev/null 2>&1 || true
exit 0
