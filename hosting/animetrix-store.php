<?php
/*
 * Almacén de datos de Animetrix y AnimetrixLat (reemplaza a Vercel Blob).
 * Guarda archivos JSON pequeños (catálogo, pedidos, ajustes del panel) en tu hosting.
 *
 * Instalación (una sola vez):
 *   1. Cambia CLAVE (abajo) por una clave larga y aleatoria (mínimo 32 caracteres, sin espacios).
 *   2. Sube este archivo a public_html con el Administrador de archivos (ej.: public_html/animetrix-store.php).
 *   3. En Vercel, en los dos proyectos (animetrix y animetrixlat) → Settings → Environment Variables:
 *        STORE_URL = https://TU-DOMINIO/animetrix-store.php
 *        STORE_KEY = la misma clave
 *      y vuelve a desplegar.
 *
 * Los datos se guardan en la carpeta "animetrix-data", fuera de public_html si el hosting lo permite
 * (si no, adentro y bloqueada con .htaccess). Nadie puede leerlos ni cambiarlos sin la clave.
 */

const CLAVE = 'CAMBIA-ESTO-POR-UNA-CLAVE-LARGA';
const MAX_BYTES = 20 * 1024 * 1024;   // tamaño máximo de un archivo

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
header('X-Content-Type-Options: nosniff');

function out($code, $data) {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

if (CLAVE === 'CAMBIA-ESTO-POR-UNA-CLAVE-LARGA' || strlen(CLAVE) < 32) {
    out(500, ['error' => 'Falta configurar CLAVE en animetrix-store.php (mínimo 32 caracteres).']);
}
$key = isset($_SERVER['HTTP_X_STORE_KEY']) ? (string) $_SERVER['HTTP_X_STORE_KEY'] : '';
if ($key === '' || !hash_equals(CLAVE, $key)) {
    usleep(300000);   // frena a quien pruebe claves
    out(401, ['error' => 'No autorizado']);
}

// Carpeta de datos: fuera de public_html si se puede; si no, adentro y bloqueada.
$dir = dirname(__DIR__) . '/animetrix-data';
if (!is_dir($dir) && !@mkdir($dir, 0700, true)) {
    $dir = __DIR__ . '/animetrix-data';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
}
if (!is_dir($dir) || !is_writable($dir)) out(500, ['error' => 'No se puede escribir en la carpeta animetrix-data']);
if (strpos(realpath($dir), realpath(__DIR__)) === 0 && !file_exists($dir . '/.htaccess')) {
    @file_put_contents($dir . '/.htaccess', "Require all denied\nDeny from all\n");
}

$op = isset($_GET['op']) ? (string) $_GET['op'] : '';
$path = isset($_GET['path']) ? (string) $_GET['path'] : (isset($_GET['prefix']) ? (string) $_GET['prefix'] : '');
$validPath = $path !== '' && preg_match('#^[A-Za-z0-9][A-Za-z0-9/_.-]{0,250}$#', $path) && strpos($path, '..') === false
    && strpos($path, '//') === false && substr($path, -4) !== '.tmp' && basename($path) !== '.htaccess';
$file = $dir . '/' . $path;

switch ($op) {
    case 'get':
        if (!$validPath) out(400, ['error' => 'Ruta inválida']);
        if (!is_file($file)) out(404, ['error' => 'No existe']);
        header('Content-Type: application/octet-stream');
        header('Content-Length: ' . filesize($file));
        http_response_code(200);
        readfile($file);
        exit;

    case 'put':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['error' => 'Usa POST']);
        if (!$validPath || substr($path, -1) === '/') out(400, ['error' => 'Ruta inválida']);
        $body = file_get_contents('php://input');
        if ($body === false) out(400, ['error' => 'Sin datos']);
        if (strlen($body) > MAX_BYTES) out(413, ['error' => 'Archivo demasiado grande']);
        if (!is_dir(dirname($file)) && !@mkdir(dirname($file), 0700, true)) out(500, ['error' => 'No se pudo crear la carpeta']);
        // Se escribe en un archivo temporal y se renombra: quien lee nunca ve un archivo a medias.
        $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        if (file_put_contents($tmp, $body, LOCK_EX) === false || !@rename($tmp, $file)) {
            @unlink($tmp);
            out(500, ['error' => 'No se pudo guardar']);
        }
        out(200, ['pathname' => $path, 'size' => strlen($body)]);

    case 'del':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['error' => 'Usa POST']);
        if (!$validPath) out(400, ['error' => 'Ruta inválida']);
        if (is_file($file)) @unlink($file);
        out(200, ['ok' => true]);

    case 'list':
        if ($path !== '' && !$validPath) out(400, ['error' => 'Prefijo inválido']);
        $blobs = [];
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if (!$f->isFile()) continue;
            $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($dir) + 1));
            if ($rel === '.htaccess' || substr($rel, -4) === '.tmp') continue;
            if ($path !== '' && strpos($rel, $path) !== 0) continue;
            $blobs[] = ['pathname' => $rel, 'size' => $f->getSize(), 'uploadedAt' => gmdate('c', $f->getMTime())];
            if (count($blobs) >= 5000) break;
        }
        usort($blobs, function ($a, $b) { return strcmp($b['uploadedAt'], $a['uploadedAt']); });
        out(200, ['blobs' => $blobs]);

    default:
        out(400, ['error' => 'Operación desconocida']);
}
