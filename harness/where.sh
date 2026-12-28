# Where the lab lives, for the shell scripts here: harness/lab.env, which you make from harness/lab.env.example.
ENV_FILE=$(cd "$(dirname "$0")" && pwd)/lab.env
[ -f "$ENV_FILE" ] || { echo "make harness/lab.env first, see harness/lab.env.example" >&2; exit 1; }
. "$ENV_FILE"; CHROME_APP=${CHROME_APP:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}
