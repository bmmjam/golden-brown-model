#!/bin/bash
set -eu

project="$(cd "$(dirname "$0")" && pwd)"
if [[ ! -f "$project/web/index.html" ]]; then
    project="$HOME/golden-brown"
fi
web="$project/web"
if [[ ! -f "$web/assets/knight.glb" ]]; then
    echo "Не нашёл модель рыцаря в $web/assets."
    exit 1
fi

url="http://127.0.0.1:8765/"
game_is_ready() {
    /usr/bin/curl --noproxy '*' --silent --fail --max-time 1 "${url}index.html" | /usr/bin/cmp -s "$web/index.html" -
}

if ! game_is_ready; then
    # Keep the loopback server alive after the launcher window closes.
    nohup python3 -m http.server 8765 --bind 127.0.0.1 --directory "$web" </dev/null >/dev/null 2>&1 &
    server_pid=$!
    for ((attempt=0; attempt<50; attempt++)); do
        if game_is_ready; then break; fi
        if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
        sleep 0.1
    done
    if ! game_is_ready; then
        echo "Не удалось запустить Golden Brown на порту 8765."
        exit 1
    fi
fi
exec /usr/bin/open "$url"
