<?php

// Cashfree payment webhooks in Laravel.
//
// 1. config/services.php:
//      'cashfree' => ['secret_key' => env('CASHFREE_SECRET_KEY')],
// 2. routes/api.php (API routes have no CSRF check):
//      Route::post('/webhooks/payments', \App\Http\Controllers\PaymentWebhookController::class);
// 3. A migration for the table that remembers recorded payments:
//      Schema::create('paid_payments', function (Blueprint $t) {
//          $t->string('payment_id', 64)->primary();
//          $t->string('order_id', 64)->nullable();
//          $t->unsignedBigInteger('amount_paise');
//          $t->timestamps();
//      });

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class PaymentWebhookController extends Controller
{
    public function __invoke(Request $request): Response
    {
        // getContent() is the exact bytes. Do not use $request->input() before checking.
        $raw = $request->getContent();
        $header = fn (string $name): string => (string) $request->header($name, '');
        try {
            [$status, $text] = $this->handle($raw, $header);
        } catch (\Throwable $e) {
            Log::error('payment webhook failed', ['error' => $e->getMessage()]);
            [$status, $text] = [500, 'Not saved'];
        }
        return response($text, $status)->header('Content-Type', 'text/plain');
    }

    // Returns [status, text]. Answers 2xx only after the payment is saved.
    private function handle(string $raw, callable $header): array
    {
        if (!$this->signatureIsValid($raw, $header)) {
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
        $first = DB::transaction(function () use ($paymentId, $orderId, $amountPaise) {
            $inserted = DB::table('paid_payments')->insertOrIgnore([
                'payment_id' => $paymentId,
                'order_id' => $orderId,
                'amount_paise' => $amountPaise,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            if ($inserted === 1) {
                // TODO: mark $orderId as paid here.
            }
            return $inserted === 1;
        });
        return [200, $first ? 'Recorded' : 'Already recorded'];
    }

    // Checks the Cashfree signature over the exact bytes received.
    private function signatureIsValid(string $raw, callable $header): bool
    {
        $secret = (string) config('services.cashfree.secret_key');
        if ($secret === '') {
            throw new \RuntimeException('Set CASHFREE_SECRET_KEY and services.cashfree.secret_key');
        }
        $timestamp = (string) $header('X-Webhook-Timestamp');
        $given = (string) $header('X-Webhook-Signature');
        $expected = base64_encode(hash_hmac('sha256', $timestamp . $raw, $secret, true));
        return hash_equals($expected, $given);
    }
}
