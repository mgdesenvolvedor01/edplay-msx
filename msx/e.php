<?php
/*
 * EDPLAY TV - página "Entrar pelo celular".
 * O cliente aponta a câmera para o QR code da TV, abre esta página e digita
 * usuário e senha. A TV pega os dados sozinha e entra.
 * Os dados ficam só alguns segundos em data/pair (fechada para a internet).
 */
require __DIR__ . '/config.php';

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'");

$APP = isset($EDPLAY_APP_NAME) ? $EDPLAY_APP_NAME : 'EDPLAY';
$dir = __DIR__ . '/data/pair';
$ttl = 900;

function h($s) {
    return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
}

$code = strtoupper(isset($_POST['c']) ? (string) $_POST['c'] : (isset($_GET['c']) ? (string) $_GET['c'] : ''));
$code = preg_replace('/[^A-Z0-9]/', '', $code);
$state = 'form';
$msg = '';

$file = $dir . '/' . $code . '.php';
$rec = null;
if (strlen($code) === 6 && is_file($file) && @filemtime($file) >= time() - $ttl) {
    $rec = json_decode(preg_replace('/^<\?php[^\n]*\n/', '', (string) @file_get_contents($file)), true);
}
if (!is_array($rec)) {
    $state = $code === '' ? 'nocode' : 'expired';
} elseif (isset($rec['u'])) {
    $state = 'done';
}

if ($state === 'form' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $u = trim(isset($_POST['u']) ? (string) $_POST['u'] : '');
    $p = trim(isset($_POST['p']) ? (string) $_POST['p'] : '');
    if ($u === '' || $p === '' || strlen($u) > 64 || strlen($p) > 64) {
        $msg = 'Digite o usuário e a senha.';
    } else {
        $rec['u'] = $u;
        $rec['p'] = $p;
        if (@file_put_contents($file, "<?php exit; ?>\n" . json_encode($rec), LOCK_EX) === false) {
            $msg = 'Não deu certo. Tente de novo.';
        } else {
            $state = 'done';
        }
    }
}
?><!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Entrar na TV · <?php echo h($APP); ?></title>
<style>
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #fff;
       background: linear-gradient(160deg, #141414 0%, #2a0d0f 60%, #5c0f14 100%); display: flex; align-items: center; justify-content: center; padding: 20px; }
.box { width: 100%; max-width: 380px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.12); border-radius: 18px; padding: 28px 22px; }
img { display: block; width: 84px; height: 84px; margin: 0 auto 14px; border-radius: 18px; }
h1 { font-size: 22px; text-align: center; margin: 0 0 6px; }
p { color: rgba(255,255,255,.75); text-align: center; margin: 0 0 20px; line-height: 1.4; }
label { display: block; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: rgba(255,255,255,.6); margin: 14px 0 6px; }
input { width: 100%; font-size: 18px; padding: 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.35); color: #fff; }
button { width: 100%; margin-top: 22px; font-size: 18px; font-weight: 600; padding: 15px; border: 0; border-radius: 12px; background: #d32f2f; color: #fff; }
.err { color: #ff8a80; text-align: center; margin-top: 12px; }
.code { text-align: center; color: rgba(255,255,255,.5); font-size: 13px; margin-top: 18px; }
</style>
</head>
<body>
<div class="box">
<img src="/msx/img/logo.png" alt="">
<?php if ($state === 'form') { ?>
  <h1>Entrar na TV</h1>
  <p>Digite o usuário e a senha que você recebeu.</p>
  <form method="post" action="/msx/e.php" autocomplete="off">
    <input type="hidden" name="c" value="<?php echo h($code); ?>">
    <label for="u">Usuário</label>
    <input id="u" name="u" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="64" required>
    <label for="p">Senha</label>
    <input id="p" name="p" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="64" required>
    <button type="submit">Entrar na TV</button>
    <?php if ($msg !== '') { ?><div class="err"><?php echo h($msg); ?></div><?php } ?>
  </form>
  <div class="code">Código da TV: <?php echo h($code); ?></div>
<?php } elseif ($state === 'done') { ?>
  <h1>Pronto!</h1>
  <p>Agora olhe para a TV: ela entra sozinha em alguns segundos.</p>
<?php } elseif ($state === 'expired') { ?>
  <h1>Código vencido</h1>
  <p>Este código não vale mais. Na TV, volte para a tela de entrada e aponte a câmera para o QR code novo.</p>
<?php } else { ?>
  <h1>Entrar na TV</h1>
  <p>Aponte a câmera do celular para o QR code que aparece na TV.</p>
<?php } ?>
</div>
</body>
</html>
