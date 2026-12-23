<?php
// Cashfree payment webhooks in plain PHP (7.4 or newer).
// Set CASHFREE_SECRET_KEY and DATABASE_DSN (plus DATABASE_USER and DATABASE_PASSWORD if needed).
// Create this table once:
//   CREATE TABLE paid_payments (
//     payment_id VARCHAR(64) PRIMARY KEY,
//     order_id VARCHAR(64),
//     amount_paise BIGINT,
//     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
//   );

declare(strict_types=1);

// Checks the Cashfree signature over the exact bytes received.
function signature_is_valid(string $raw, callable $header): bool
{
    $secret = (string) getenv('CASHFREE_SECRET_KEY');
    if ($secret === '') {
        throw new RuntimeException('Set CASHFREE_SECRET_KEY');
    }
    $timestamp = (string) $header('X-Webhook-Timestamp');
    $given = (string) $header('X-Webhook-Signature');
    $expected = base64_encode(hash_hmac('sha256', $timestamp . $raw, $secret, true));
    return hash_equals($expected, $given);
}

// Records a payment once. Returns true the first time a payment id is seen.
function record_payment_once(string $paymentId, ?string $orderId, int $amountPaise): bool
{
    $pdo = new PDO((string) getenv('DATABASE_DSN'), getenv('DATABASE_USER') ?: null, getenv('DATABASE_PASSWORD') ?: null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    try {
        $pdo->prepare('INSERT INTO paid_payments (payment_id, order_id, amount_paise) VALUES (?, ?, ?)')
            ->execute([$paymentId, $orderId, $amountPaise]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000' || $e->getCode() === '23505') {
            return false; // already recorded
        }
        throw $e;
    }
    // TODO: mark $orderId as paid here, ideally in the same transaction.
    return true;
}

// Returns [status, text]. Answers 2xx only after the payment is saved.
function handle_payment_webhook(string $raw, callable $header): array
{
    if (!signature_is_valid($raw, $header)) {
        return [401, 'Bad signature'];
    }
    $event = json_decode($raw, true);
    if (!is_array($event)) {
        return [400, 'Not JSON'];
    }
    if (($event['type'] ?? '') !== 'PAYMENT_SUCCESS_WEBHOOK') {
        return [200, 'Ignored'];
    }
    $payment = $event['data']['payment'] ?? null;
    if (!is_array($payment) || !isset($payment['cf_payment_id']) || ($payment['payment_status'] ?? '') !== 'SUCCESS') {
        return [200, 'Ignored'];
    }
    $paymentId = (string) $payment['cf_payment_id'];
    $orderId = $event['data']['order']['order_id'] ?? null;
    $amountPaise = (int) round(((float) ($payment['payment_amount'] ?? 0)) * 100);
    $first = record_payment_once($paymentId, $orderId, $amountPaise);
    return [200, $first ? 'Recorded' : 'Already recorded'];
}

if (PHP_SAPI !== 'cli') {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        http_response_code(405);
        exit;
    }
    // php://input is the exact bytes. Do not read $_POST.
    $raw = (string) file_get_contents('php://input');
    $header = static function (string $name): string {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        return (string) ($_SERVER[$key] ?? '');
    };
    try {
        [$status, $text] = handle_payment_webhook($raw, $header);
    } catch (Throwable $e) {
        error_log('payment webhook failed: ' . $e->getMessage());
        [$status, $text] = [500, 'Not saved'];
    }
    http_response_code($status);
    header('Content-Type: text/plain');
    echo $text;
}
