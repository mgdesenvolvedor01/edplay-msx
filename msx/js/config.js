/* Configuração do EDPLAY para TV (Media Station X).
   Depois de mudar algo aqui, aumente o número "?v=" no plugin.html para as TVs baixarem a versão nova. */
var EDPLAY_CONFIG = {
    appName: "EDPLAY",
    version: "1.0.0",
    /* Mesmo painel que o app Android usa (src/config.ts) */
    panelUrl: "https://painel.mgplay.top/api/app",
    /* Ponte no seu servidor (api.php). Deixe "" se o servidor não tiver PHP. */
    proxyUrl: "api.php",
    /* Lista de demonstração (usuário "demo", senha "edplay"), igual ao app Android */
    demoM3u: "https://painel.mgplay.top/demo.m3u",
    /* Quantos itens carregar por vez nas listas grandes */
    chunk: 48
};
