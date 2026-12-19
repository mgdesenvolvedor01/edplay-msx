#!/bin/bash
# Instala ou atualiza o EDPLAY TV na VPS (Caddy).
# Uso na VPS (como root):
#   curl -sL https://github.com/mgdesenvolvedor01/edplay-msx/archive/refs/heads/main.tar.gz | tar xz -C /tmp && bash /tmp/edplay-msx-main/instalar.sh
# Faz backup de tudo o que troca, em /root/backups.
set -u
HOST="${EDPLAY_HOST:-msx.mgplay.top}"
# Domínio curto que o cliente também pode digitar (manda /msx/ para o HOST)
CURTO="${EDPLAY_CURTO:-mgplay.top}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BK="/root/backups/edplay-$STAMP"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"

ok()   { echo "[OK] $*"; }
pare() { echo "[PARE] $*"; echo "Nada foi trocado depois deste ponto. Mande uma foto desta tela."; exit 1; }

mkdir -p "$BK"

# 1) Caddy
command -v caddy >/dev/null 2>&1 || pare "Não achei o Caddy instalado direto na VPS (pode estar em Docker). $(command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}} {{.Image}}' | head -5)"
[ -f "$CADDYFILE" ] || pare "Não achei o arquivo $CADDYFILE."
cp "$CADDYFILE" "$BK/Caddyfile"
ok "Backup do Caddyfile em $BK/Caddyfile"

# 2) Descobre a pasta do site no bloco de $HOST
ROOT="$(python3 - "$CADDYFILE" "$HOST" <<'PY'
import re, sys
path, host = sys.argv[1], sys.argv[2]
lines = open(path, encoding="utf-8").read().split("\n")
depth = 0; inblock = False; root = ""
for line in lines:
    s = line.strip()
    if depth == 0 and s.endswith("{"):
        addrs = [re.sub(r":(443|80)$", "", a.strip().replace("https://", "").replace("http://", "")) for a in s[:-1].split(",")]
        inblock = host in addrs
    if inblock and depth == 1:
        m = re.match(r"root\s+(?:\*\s+)?(\S+)", s)
        if m: root = m.group(1)
    depth += line.count("{") - line.count("}")
    if depth == 0: inblock = False
print(root)
PY
)"
[ -n "$ROOT" ] || ROOT="/var/www/$HOST"
ok "Pasta do site: $ROOT"

# 3) Backup da versão antiga e cópia da nova
mkdir -p "$ROOT"
if [ -d "$ROOT/msx" ]; then
    tar czf "$BK/msx-antigo.tar.gz" -C "$ROOT" msx
    ok "Backup da versão antiga em $BK/msx-antigo.tar.gz"
    [ -f "$ROOT/msx/data/allowed.php" ] && cp "$ROOT/msx/data/allowed.php" "$BK/allowed.php"
    rm -rf "$ROOT/msx"
fi
cp -r "$HERE/msx" "$ROOT/msx"
[ -f "$BK/allowed.php" ] && cp "$BK/allowed.php" "$ROOT/msx/data/allowed.php"
chmod -R a+rX "$ROOT/msx"
ok "Arquivos novos em $ROOT/msx"

# 4) PHP para a ponte (api.php)
if ! ls /run/php/php*-fpm.sock >/dev/null 2>&1; then
    echo "Instalando PHP (pode levar 1 ou 2 minutos)..."
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq >/dev/null 2>&1
    apt-get install -y -qq php-fpm php-curl >/dev/null 2>&1 || pare "Não consegui instalar o PHP."
fi
SOCK="$(ls /run/php/php*-fpm.sock 2>/dev/null | head -1)"
[ -n "$SOCK" ] || pare "O PHP foi instalado, mas não achei o arquivo .sock em /run/php."
PHPUSER="$(ps -o user= -C "$(basename "$(ls /usr/sbin/php-fpm* | head -1)")" 2>/dev/null | grep -v root | head -1)"
[ -n "$PHPUSER" ] || PHPUSER="www-data"
chown -R "$PHPUSER" "$ROOT/msx/data"
chmod 750 "$ROOT/msx/data"
ok "PHP pronto ($SOCK)"

# 5) Bloco do Caddy para $HOST (CORS, iframe liberado, pasta data fechada, PHP)
NEW="$BK/Caddyfile.novo"
python3 - "$CADDYFILE" "$HOST" "$ROOT" "$SOCK" "$NEW" <<'PY' || pare "Não consegui montar o Caddyfile novo."
import re, sys
path, host, root, sock, out = sys.argv[1:6]
block = """%s {
\troot * %s
\t@interno path /msx/data/* /msx/config.php
\trespond @interno 404
\t@celular path_regexp celular ^/e/([A-Za-z0-9]{4,8})$
\trewrite @celular /msx/e.php?c={re.celular.1}
\t@json path *.json
\theader @json Access-Control-Allow-Origin "*"
\theader @json Cache-Control "no-cache"
\theader -X-Frame-Options
\tphp_fastcgi unix/%s
\tfile_server
}

http://%s {
\t@start path /msx/start.json
\thandle @start {
\t\troot * %s
\t\theader Access-Control-Allow-Origin "*"
\t\theader Cache-Control "no-cache"
\t\tfile_server
\t}
\thandle {
\t\tredir https://{host}{uri} 308
\t}
}""" % (host, root, sock, host, root)
lines = open(path, encoding="utf-8").read().split("\n")
res = []; depth = 0; skipping = False; replaced = False
for line in lines:
    s = line.strip()
    if depth == 0 and not skipping and s.endswith("{"):
        addrs = [re.sub(r":(443|80)$", "", a.strip().replace("https://", "").replace("http://", "")) for a in s[:-1].split(",")]
        if host in addrs:
            if len(addrs) > 1:
                sys.stderr.write("O bloco de %s divide espaço com outros endereços: %s\n" % (host, s)); sys.exit(1)
            skipping = True
    if not skipping:
        res.append(line)
    depth += line.count("{") - line.count("}")
    if skipping and depth == 0:
        skipping = False
        if not replaced:
            res.append(block); replaced = True
if not replaced:
    res.append(""); res.append(block)
open(out, "w", encoding="utf-8").write(re.sub(r"\n{3,}", "\n\n", "\n".join(res)).rstrip("\n") + "\n")
PY
# 5b) Domínio curto: no bloco de $CURTO, só o caminho /msx/ vai para https://$HOST/msx/
#     (o resto do site de $CURTO continua igual)
python3 - "$NEW" "$CURTO" "$HOST" <<'PY' || pare "Não consegui preparar o domínio curto $CURTO."
import re, sys
path, short, host = sys.argv[1:4]
MARK = "# EDPLAY TV (domínio curto)"
txt = open(path, encoding="utf-8").read()
lines = [l for l in txt.split("\n") if MARK not in l]
# tira o bloco http:// que este instalador criou antes
out = []; skip = False; depth = 0
for l in lines:
    s = l.strip()
    if depth == 0 and s == "http://%s { #edplay" % short:
        skip = True
    if not skip:
        out.append(l)
    depth += l.count("{") - l.count("}")
    if skip and depth == 0:
        skip = False
lines = out
ins = ['\theader /msx/* Access-Control-Allow-Origin "*" ' + MARK,
       '\tredir /msx/* https://%s{uri} 308 %s' % (host, MARK)]
res = []; depth = 0; found = False; has_http = False
for l in lines:
    s = l.strip()
    res.append(l)
    if depth == 0 and s.endswith("{") and not s.startswith("("):
        addrs = [a.strip() for a in s[:-1].split(",")]
        plain = [re.sub(r":(443|80)$", "", a.replace("https://", "").replace("http://", "")) for a in addrs]
        if short in plain:
            if any(a.startswith("http://") for a in addrs):
                has_http = True
            res.extend(ins)
            found = True
    depth += l.count("{") - l.count("}")
if not found:
    sys.stderr.write("Bloco de %s nao encontrado; dominio curto nao configurado.\n" % short)
    sys.exit(0)
if not has_http:
    res.append("")
    res.append("http://%s { #edplay" % short)
    res.extend(ins)
    res.append("\tredir https://{host}{uri} 308")
    res.append("}")
open(path, "w", encoding="utf-8").write(re.sub(r"\n{3,}", "\n\n", "\n".join(res)).rstrip("\n") + "\n")
PY

if caddy validate --config "$NEW" --adapter caddyfile >/dev/null 2>&1; then
    cp "$NEW" "$CADDYFILE"
    if systemctl reload caddy 2>/dev/null || caddy reload --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1; then
        ok "Caddy atualizado e recarregado"
    else
        cp "$BK/Caddyfile" "$CADDYFILE"
        pare "O Caddy não recarregou. Voltei o Caddyfile antigo."
    fi
else
    caddy validate --config "$NEW" --adapter caddyfile 2>&1 | tail -3
    pare "O Caddyfile novo tem erro. Mantive o antigo."
fi

echo
echo "=============================================="
echo " EDPLAY TV instalado em https://$HOST/msx/"
echo " Backup em: $BK"
echo "=============================================="
