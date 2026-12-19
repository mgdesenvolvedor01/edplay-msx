# EDPLAY TV (Media Station X)

Versão do app EDPLAY para TVs Samsung, LG e outras, dentro do Media Station X.

- `msx/start.json`: primeiro arquivo que o MSX abre.
- `msx/plugin.html` + `msx/js/app.js`: o app (Interaction Plugin, JavaScript ES5).
- `msx/js/config.js`: endereço do painel, nome e versão.
- `msx/api.php` + `msx/config.php`: ponte para o painel e o Xtream e códigos da entrada pelo celular (precisa de PHP com curl).
- `msx/e.php`: página do celular (QR code da TV leva para `msx.mgplay.top/e/CÓDIGO`).
- `msx/js/qrcode.js`: gerador de QR code (Kazuhiko Arase, licença MIT).
- `instalar.sh`: instala ou atualiza no servidor, com backup automático.
- `Caddyfile.exemplo`: configuração do Caddy (CORS, iframe e pasta de dados fechada).

## Como o cliente entra
No Media Station X: Settings → Start Parameter → Setup, digitar `mgplay.top` (ou `msx.mgplay.top`), ativar o cadeado (HTTPS) e confirmar.
Na tela de entrada: apontar a câmera do celular para o QR code e digitar usuário e senha no celular, ou digitar pelo controle.

## Atualizar sem o cliente reinstalar
Troque os arquivos no servidor e aumente o número `?v=` no `plugin.html`. Na próxima vez que o app abrir, a TV pega a versão nova.
