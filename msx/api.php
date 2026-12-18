<?php
/*
 * EDPLAY TV - ponte (proxy) entre a TV e o painel / servidor Xtream.
 * Só é usada quando a TV não consegue falar direto com o servidor
 * (bloqueio de CORS ou servidor só em http com o app em https).
 *
 * Segurança:
 * - Só aceita POST vindo do próprio plugin.
 * - Painel: só o endereço fixo de config.php.
 * - Xtream: só player_api.php, só os parâmetros conhecidos e só servidores
 *   que o seu painel já informou (ou que estão em config.php).
 * - Não grava senha em nenhum lugar e não escreve log.
 */

require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function fail($code, $message) {
    http_response_code($code);
    echo json_encode(array('error' => 'proxy', 'message' => $message));
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'Método não permitido.');

$raw = file_get_contents('php://input', false, null, 0, 65536);
$in = json_decode($raw, true);
if (!is_array($in) || !isset($in['t'])) fail(400, 'Pedido inválido.');

/* ---------- lista de servidores permitidos ---------- */
$allowFile = __DIR__ . '/data/allowed.php';

function load_allowed($file) {
    $list = array();
    if (is_file($file)) {
        $txt = (string) @file_get_contents($file);
        $txt = preg_replace('/^<\?php[^\n]*\n/', '', $txt);
        $arr = json_decode($txt, true);
        if (is_array($arr)) $list = $arr;
    }
    return $list;
}

function remember_host($file, $url) {
    $host = strtolower((string) parse_url($url, PHP_URL_HOST));
    if ($host === '') return;
    $port = parse_url($url, PHP_URL_PORT);
    $key = $host . ($port ? ':' . $port : '');
    $list = load_allowed($file);
    if (in_array($key, $list, true)) return;
    array_unshift($list, $key);
    $list = array_slice($list, 0, 30);
    @file_put_contents($file, "<?php exit; ?>\n" . json_encode($list), LOCK_EX);
}

function host_allowed($file, $url) {
    global $EDPLAY_ALLOWED_HOSTS;
    $host = strtolower((string) parse_url($url, PHP_URL_HOST));
    $port = parse_url($url, PHP_URL_PORT);
    $key = $host . ($port ? ':' . $port : '');
    $list = array_merge($EDPLAY_ALLOWED_HOSTS, load_allowed($file));
    return in_array($key, $list, true) || in_array($host, $list, true);
}

/* ---------- requisição para fora ---------- */
function fetch_url($url, $method, $body, $type, $timeout) {
    $ch = curl_init($url);
    $headers = array('Accept: application/json, */*');
    if ($type) $headers[] = 'Content-Type: ' . $type;
    curl_setopt_array($ch, array(
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 3,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_USERAGENT => 'EDPLAY/1.0',
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_ENCODING => ''
    ));
    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    }
    $out = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_errno($ch);
    curl_close($ch);
    if ($out === false || $err) fail(502, 'O servidor não respondeu para a ponte.');
    return array($code, $out);
}

$t = $in['t'];

if ($t === 'panel') {
    if (!isset($in['body']) || !is_array($in['body'])) fail(400, 'Pedido inválido.');
    $b = $in['body'];
    $allowedKeys = array('action', 'mac', 'key', 'model', 'version', 'code');
    $clean = array();
    foreach ($allowedKeys as $k) {
        if (isset($b[$k]) && is_scalar($b[$k])) $clean[$k] = substr((string) $b[$k], 0, 120);
    }
    if (!isset($clean['action']) || !in_array($clean['action'], array('init', 'redeem'), true)) fail(400, 'Ação inválida.');
    list($code, $out) = fetch_url($EDPLAY_PANEL_URL, 'POST', json_encode($clean), 'application/json', 25);
    $json = json_decode($out, true);
    if (is_array($json)) {
        if (!empty($json['server'])) remember_host($allowFile, $json['server']);
        if (!empty($json['playlist']['url'])) remember_host($allowFile, $json['playlist']['url']);
    }
    http_response_code($code ? $code : 502);
    echo $out;
    exit;
}

if ($t === 'x') {
    $server = isset($in['server']) ? rtrim((string) $in['server'], '/') : '';
    if (!preg_match('#^https?://[^/\s]+(/[^\s?\#]*)?$#i', $server)) fail(400, 'Servidor inválido.');
    if (!host_allowed($allowFile, $server)) fail(403, 'Servidor não autorizado na ponte. Abra o app de novo para o painel liberar.');
    $q = isset($in['q']) && is_array($in['q']) ? $in['q'] : array();
    $keys = array('username', 'password', 'action', 'category_id', 'vod_id', 'series_id', 'stream_id', 'limit');
    $params = array();
    foreach ($keys as $k) {
        if (isset($q[$k]) && is_scalar($q[$k]) && $q[$k] !== '') $params[$k] = substr((string) $q[$k], 0, 200);
    }
    if (!isset($params['username']) || !isset($params['password'])) fail(400, 'Faltou usuário ou senha.');
    list($code, $out) = fetch_url($server . '/player_api.php?' . http_build_query($params), 'GET', null, null, 60);
    http_response_code($code ? $code : 502);
    echo $out;
    exit;
}

if ($t === 'm3u') {
    $url = isset($in['url']) ? (string) $in['url'] : '';
    if (!preg_match('#^https?://#i', $url)) fail(400, 'Link inválido.');
    $demo = $EDPLAY_DEMO_M3U !== '' && $url === $EDPLAY_DEMO_M3U;
    if (!$demo && !host_allowed($allowFile, $url)) fail(403, 'Lista não autorizada na ponte.');
    header('Content-Type: text/plain; charset=utf-8');
    list($code, $out) = fetch_url($url, 'GET', null, null, 60);
    http_response_code($code ? $code : 502);
    echo $out;
    exit;
}

fail(400, 'Pedido inválido.');
