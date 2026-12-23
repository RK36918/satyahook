<?php

// Razorpay payment webhooks in Laravel.
//
// 1. config/services.php:
//      'razorpay' => ['webhook_secret' => env('RAZORPAY_WEBHOOK_SECRET')],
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
        if (!in_array($event['event'] ?? '', ['payment.captured', 'order.paid'], true)) {
            return [200, 'Ignored'];
        }
        $payment = $event['payload']['payment']['entity'] ?? null;
        if (!is_array($payment) || empty($payment['id'])) {
            return [200, 'Ignored'];
        }
        $paymentId = (string) $payment['id'];
        $orderId = $payment['order_id'] ?? null;
        $amountPaise = (int) ($payment['amount'] ?? 0);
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

    // Checks the Razorpay signature over the exact bytes received.
    private function signatureIsValid(string $raw, callable $header): bool
    {
        $secret = (string) config('services.razorpay.webhook_secret');
        if ($secret === '') {
            throw new \RuntimeException('Set RAZORPAY_WEBHOOK_SECRET and services.razorpay.webhook_secret');
        }
        $given = (string) $header('X-Razorpay-Signature');
        $expected = hash_hmac('sha256', $raw, $secret);
        return hash_equals($expected, $given);
    }
}
