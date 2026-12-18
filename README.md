# EDPLAY TV (Media Station X)

Versão do app EDPLAY para TVs Samsung, LG e outras, dentro do Media Station X.

- `msx/start.json`: primeiro arquivo que o MSX abre.
- `msx/plugin.html` + `msx/js/app.js`: o app (Interaction Plugin, JavaScript ES5).
- `msx/js/config.js`: endereço do painel, nome e versão.
- `msx/api.php` + `msx/config.php`: ponte opcional para o painel e o Xtream (precisa de PHP com curl).
- `instalar.sh`: instala ou atualiza no servidor, com backup automático.
- `Caddyfile.exemplo`: configuração do Caddy (CORS, iframe e pasta de dados fechada).

## Como o cliente entra
No Media Station X: Settings → Start Parameter → Setup, digitar `msx.mgplay.top`, ativar o cadeado (HTTPS) e confirmar.

## Atualizar sem o cliente reinstalar
Troque os arquivos no servidor e aumente o número `?v=` no `plugin.html`. Na próxima vez que o app abrir, a TV pega a versão nova.
