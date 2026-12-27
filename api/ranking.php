<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

$dataDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'data';
$dataFile = $dataDir . DIRECTORY_SEPARATOR . 'rankings.json';

if (!is_dir($dataDir)) {
    mkdir($dataDir, 0775, true);
}

function respond(int $status, array $payload): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
}

function sortRankings(array &$rankings): void {
    usort($rankings, static function (array $a, array $b): int {
        $ta = (int)($a['timeMs'] ?? PHP_INT_MAX);
        $tb = (int)($b['timeMs'] ?? PHP_INT_MAX);
        if ($ta !== $tb) {
            return $ta <=> $tb;
        }
        return strcmp((string)($a['createdAt'] ?? ''), (string)($b['createdAt'] ?? ''));
    });
}

function sanitizeNick(string $raw): string {
    // Remove caracteres de controle e quebras de linha
    $clean = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $raw) ?? '';
    $clean = preg_replace('/\s+/u', ' ', trim($clean)) ?? '';
    if (function_exists('mb_substr')) {
        $clean = mb_substr($clean, 0, 24, 'UTF-8');
    } else {
        $clean = substr($clean, 0, 24);
    }
    return $clean;
}

function readRankingsFromHandle($fp): array {
    rewind($fp);
    $content = stream_get_contents($fp);
    if ($content === false || trim($content) === '') {
        return [];
    }
    $decoded = json_decode($content, true);
    if (!is_array($decoded)) {
        return [];
    }
    return array_values(array_filter($decoded, static function ($item): bool {
        return is_array($item)
            && isset($item['nick'], $item['timeMs'])
            && is_string($item['nick'])
            && is_numeric($item['timeMs']);
    }));
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    header('Allow: GET, POST, OPTIONS');
    respond(204, []);
}

if ($method === 'GET') {
    if (!file_exists($dataFile)) {
        respond(200, ['ok' => true, 'rankings' => []]);
    }
    $fp = fopen($dataFile, 'r');
    if ($fp === false) {
        respond(500, ['ok' => false, 'error' => 'Não foi possível ler o ranking.']);
    }
    flock($fp, LOCK_SH);
    $rankings = readRankingsFromHandle($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    sortRankings($rankings);
    respond(200, ['ok' => true, 'rankings' => $rankings]);
}

if ($method === 'POST') {
    $rawBody = file_get_contents('php://input');
    $body = json_decode($rawBody ?: '', true);
    if (!is_array($body)) {
        respond(400, ['ok' => false, 'error' => 'JSON inválido.']);
    }

    $nick = sanitizeNick((string)($body['nick'] ?? ''));
    $nickLen = function_exists('mb_strlen') ? mb_strlen($nick, 'UTF-8') : strlen($nick);
    if ($nickLen < 1 || $nickLen > 24) {
        respond(400, ['ok' => false, 'error' => 'Informe um nick válido (1 a 24 caracteres).']);
    }

    $rawTime = $body['timeMs'] ?? null;
    if (!is_numeric($rawTime)) {
        respond(400, ['ok' => false, 'error' => 'Tempo inválido.']);
    }
    $timeMs = (int)round((float)$rawTime);
    if ($timeMs < 1000 || $timeMs > 3600000) {
        respond(400, ['ok' => false, 'error' => 'Tempo fora do intervalo permitido.']);
    }

    $cleanLaps = [];
    if (isset($body['lapTimes']) && is_array($body['lapTimes'])) {
        foreach (array_slice($body['lapTimes'], 0, 10) as $lap) {
            if (is_numeric($lap)) {
                $lapInt = (int)round((float)$lap);
                if ($lapInt > 0 && $lapInt <= 3600000) {
                    $cleanLaps[] = $lapInt;
                }
            }
        }
    }

    $entry = [
        'id' => bin2hex(random_bytes(6)),
        'nick' => $nick,
        'timeMs' => $timeMs,
        'lapTimes' => $cleanLaps,
        'createdAt' => gmdate('c'),
    ];

    $fp = fopen($dataFile, 'c+');
    if ($fp === false) {
        respond(500, ['ok' => false, 'error' => 'Não foi possível abrir o arquivo de ranking.']);
    }

    if (!flock($fp, LOCK_EX)) {
        fclose($fp);
        respond(500, ['ok' => false, 'error' => 'Não foi possível travar o arquivo de ranking.']);
    }

    $rankings = readRankingsFromHandle($fp);
    $rankings[] = $entry;
    sortRankings($rankings);

    ftruncate($fp, 0);
    rewind($fp);
    $json = json_encode($rankings, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    fwrite($fp, $json . "\n");
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    respond(201, [
        'ok' => true,
        'entry' => $entry,
        'rankings' => $rankings,
    ]);
}

header('Allow: GET, POST, OPTIONS');
respond(405, ['ok' => false, 'error' => 'Método não permitido.']);
