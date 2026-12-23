---
name: woocommerce-payments
description: Fix WooCommerce orders stuck on Pending payment, Failed or Cancelled although the customer paid through Razorpay. Use when a WooCommerce payment succeeded but the order was not updated.
license: MIT
---

# WooCommerce orders that were paid but not updated

## Before changing any order

Confirm all three in the Razorpay dashboard:

1. The payment is **Captured**. **Authorized** still has to be captured. With **Failed**, the shop has not received the money.
2. The amount and currency equal the order total exactly.
3. The payment belongs to this order. Razorpay's official plugin writes `woocommerce_order_id` in the payment's notes.

Then set the order to **Processing** and add a note with the `pay_` id. If the order was cancelled, check the stock first. Never ask the customer to pay again. Ask the shop owner before changing a real order.

## Find the cause

- **The webhook is off.** Razorpay turns a webhook off after 24 hours of failures. It stays off until someone turns it on.
- **The plugin is old.** From version 3.5.0 the Razorpay plugin sets up its webhook when its settings are saved.
- **`wp-admin` is locked.** The plugin receives its webhook at `/wp-admin/admin-post.php`. A password, an IP rule or a security plugin on `wp-admin` blocks it. Allow that one file.
- **A firewall blocks it.** Look for blocked POST requests to `admin-post.php`.
- **The address changed.** After a move or a switch to https, the webhook can still point at the old address. A redirect counts as a failure.
- **The shop is slow.** Razorpay waits 5 seconds.
- **Hold stock ran out.** WooCommerce cancels unpaid orders after the time under Settings, Products, Inventory. A longer time helps late messages, not lost ones.

Logs: WooCommerce, Status, Logs, then the Razorpay log for that day.

## Find other missed orders

Compare captured payments with orders for the same days, including **Cancelled** and **Failed** ones. A free read-only check does this for the last 30 days: https://satyahook.com/leak-check

Guide for the shop owner: https://satyahook.com/guides/woocommerce-pending-payment-razorpay

## Safety

Never ask for gateway or WooCommerce keys in a chat. Use read-only WooCommerce keys for any comparison.
