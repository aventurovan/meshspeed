<?php
/**
 * MeshSpeed — lista wersji aplikacji Android (katalog meshspeed/apk/).
 * Wgraj tu pliki o nazwach meshspeed-X.Y.Z.apk. Najnowsza wersja jest wykrywana automatycznie
 * (tę samą listę czyta api.php?action=app_latest, z którego korzysta aplikacja).
 * index.php?json=1 — lista w formacie JSON.
 */
declare(strict_types=1);

$files = [];
foreach (glob(__DIR__ . '/meshspeed-*.apk') ?: [] as $f) {
    if (!preg_match('/^meshspeed-(\d+)\.(\d+)\.(\d+)\.apk$/i', basename($f), $m)) continue;
    $files[] = ['file' => basename($f), 'version' => "$m[1].$m[2].$m[3]", 'v' => [(int)$m[1], (int)$m[2], (int)$m[3]],
                'size' => filesize($f), 'time' => filemtime($f)];
}
usort($files, fn($a, $b) => $b['v'] <=> $a['v']);

/* SHA-256 liczony raz i zapamiętywany obok pliku (.sha256), żeby nie liczyć przy każdym wejściu */
function sha_of(string $file): string {
    $p = __DIR__ . '/' . $file; $c = $p . '.sha256';
    if (is_file($c) && filemtime($c) >= filemtime($p)) return trim((string)file_get_contents($c));
    $h = hash_file('sha256', $p) ?: '';
    @file_put_contents($c, $h, LOCK_EX);
    return $h;
}

if (isset($_GET['json'])) {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['ok' => true, 'latest' => $files[0]['version'] ?? null,
        'files' => array_map(fn($x) => ['file' => $x['file'], 'version' => $x['version'], 'size' => $x['size'], 'time' => $x['time']], $files)],
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

$h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
$mb = fn($b) => number_format($b / 1048576, 2, ',', ' ') . ' MB';
$dt = fn($t) => date('d.m.Y, H:i', $t);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
?><!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MeshSpeed — aplikacja Android</title>
<style>
:root{--navy:#0f2a3a;--navy2:#163447;--line:#23465b;--ink:#eaf2f6;--ink2:#a8bfcc;--sky:#38bdf8;--mint:#4ade80}
*{box-sizing:border-box}
body{margin:0;background:var(--navy);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:28px 18px 48px}
h1{font-size:28px;margin:0 0 4px}
.sub{color:var(--ink2);margin:0 0 22px}
.card{background:var(--navy2);border:1px solid var(--line);border-radius:16px;padding:16px 18px;margin:0 0 12px;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ver{font-size:20px;font-weight:800}
.badge{font-size:12px;font-weight:800;letter-spacing:.04em;color:#0f2a3a;background:var(--mint);border-radius:999px;padding:2px 10px}
.meta{color:var(--ink2);font-size:14px;margin:4px 0 10px}
.btn{display:inline-block;background:#2f7d5f;color:#eef7f2;text-decoration:none;font-weight:700;border-radius:12px;padding:10px 18px}
.btn.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}
.sha{font:12px ui-monospace,monospace;color:var(--ink2);word-break:break-all;margin-top:10px}
.tip{border-left:4px solid #f5b942;background:rgba(245,185,66,.08);border-radius:0 12px 12px 0;padding:10px 14px;margin:22px 0 0;font-size:14.5px}
.empty{color:var(--ink2)}
</style>
</head>
<body>
<div class="wrap">
  <h1>MeshSpeed — Android</h1>
  <p class="sub">Aplikacja companion MeshCore: czat, narzędzia sieci i mapper SF6. Najnowsza wersja jest na górze.</p>
<?php if (!$files): ?>
  <div class="card empty">Brak plików. Wgraj do tego katalogu plik o nazwie <b>meshspeed-X.Y.Z.apk</b>.</div>
<?php else: foreach ($files as $i => $f): ?>
  <div class="card">
    <div class="top"><span class="ver">Wersja <?= $h($f['version']) ?></span><?php if ($i === 0): ?><span class="badge">NAJNOWSZA</span><?php endif; ?></div>
    <div class="meta"><?= $h($dt($f['time'])) ?> · <?= $h($mb($f['size'])) ?> · <?= $h($f['file']) ?></div>
    <a class="btn<?= $i ? ' ghost' : '' ?>" href="<?= $h(rawurlencode($f['file'])) ?>" download>Pobierz</a>
    <?php if ($i === 0): ?><div class="sha">SHA-256: <?= $h(sha_of($f['file'])) ?></div><?php endif; ?>
  </div>
<?php endforeach; endif; ?>
  <div class="tip"><b>Instalacja:</b> otwórz pobrany plik na telefonie i zezwól na instalację z tego źródła. Jeśli pojawi się
  Google Play Protect, wybierz „Zainstaluj mimo to”. Nowa wersja instaluje się na starą — dane w aplikacji zostają.</div>
</div>
</body>
</html>
