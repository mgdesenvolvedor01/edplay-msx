<?php
/* Configuração da ponte (api.php). Este arquivo não mostra nada se alguém abrir pelo navegador. */

/* Mesmo endereço do painel que o app Android usa */
$EDPLAY_PANEL_URL = 'https://painel.mgplay.top/api/app';

/* Lista de demonstração (usuário "demo", senha "edplay") */
$EDPLAY_DEMO_M3U = 'https://painel.mgplay.top/demo.m3u';

/* Servidores Xtream sempre liberados na ponte (opcional), ex.: array('meuservidor.com:8080').
   Os servidores que o painel informa são liberados sozinhos. */
$EDPLAY_ALLOWED_HOSTS = array();
