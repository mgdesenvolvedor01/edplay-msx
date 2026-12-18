#!/bin/bash
# Instala ou atualiza o EDPLAY TV no servidor.
# Uso: bash instalar.sh /caminho/da/pasta/do/site   (a pasta que contém, ou vai conter, "msx")
set -e
DEST="${1:?Informe a pasta do site, ex.: bash instalar.sh /var/www/msx}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$DEST"
if [ -d "$DEST/msx" ]; then
    mkdir -p /root/backups
    tar czf "/root/backups/msx-$STAMP.tar.gz" -C "$DEST" msx
    echo "Backup salvo em /root/backups/msx-$STAMP.tar.gz"
    # guarda a lista de servidores que a ponte já aprendeu
    if [ -f "$DEST/msx/data/allowed.php" ]; then cp "$DEST/msx/data/allowed.php" /tmp/edplay-allowed.php; fi
    rm -rf "$DEST/msx"
fi
cp -r "$HERE/msx" "$DEST/msx"
if [ -f /tmp/edplay-allowed.php ]; then mv /tmp/edplay-allowed.php "$DEST/msx/data/allowed.php"; fi

# PHP para a ponte (api.php)
if ! command -v php-fpm >/dev/null 2>&1 && ! ls /usr/sbin/php-fpm* >/dev/null 2>&1; then
    echo "Instalando PHP..."
    apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq php-fpm php-curl >/dev/null
fi
PHPUSER="www-data"
chown -R "$PHPUSER":"$PHPUSER" "$DEST/msx/data" 2>/dev/null || true
chmod 750 "$DEST/msx/data"
echo "Pronto. Arquivos em $DEST/msx"
ls /run/php/ 2>/dev/null | grep sock || true
