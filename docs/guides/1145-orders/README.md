# 1145 Orders

The store app: receive online orders, sell at the till, take 1145 Pay, control stock and manage staff.

- **Who uses it:** store owners, managers, operators and cashiers.
- **Where:** Android tablet or phone app, or the web at `1145.io/merchant/console`, where it can be installed.
- **App ID:** `io.lifestyle1145.orders`. **Android version:** 1.0.3.

**Contents:** [Getting in](#getting-in) · [Roles](#roles) · [Online orders](#online-orders) · [The till](#selling-at-the-till) · [Cash-up](#shift-and-cash-up) · [Refunds](#refunds-and-voids) · [1145 Pay](#1145-pay-requests) · [Stock](#stock) · [Insights, AI and team](#insights-ai-and-team) · [Problems](#common-problems) · [Technical reference](#technical-reference)

## Getting in

1. Install the app and sign in with a 1145 account. There is no separate store login.
2. If you work in more than one store, choose the store at the top of the menu.
3. The menu shows only the tabs your role allows and 1145 has switched on for the store.

Features 1145 switches on per merchant: order console, payment requests, AI assistant and POS (the till).

## Roles

| Can | Owner | Manager | Operator | Cashier |
| --- | :-: | :-: | :-: | :-: |
| Sell, run a shift, work online orders | Yes | Yes | Yes | Yes |
| 1145 Pay requests | Yes | Yes | Yes | Yes |
| Change prices, large discounts, refunds, voids | Yes | Yes | Yes | No |
| Stock, pickup address | Yes | Yes | Yes | No |
| Insights, day summary | Yes | Yes | Yes | No |
| Product catalogue | Yes | Yes | No | No |
| Team, POS settings | Yes | No | No | No |

The database checks every action, not just the menu.

## Online orders

![Online order workflow](images/workflow-online-order.png)

![Online order screens](images/screens-orders.png)

1. A new paid order fills the screen with green and sounds an alarm for 30 seconds, on any tab. Choose **Accept order**, **Silence** or **View later**.
2. Work each order across the board:

| Column | Button | Moves to |
| --- | --- | --- |
| New | Accept | Accepted |
| Accepted | Start preparing | Preparing |
| Preparing | Mark ready | Ready |
| Ready | Dispatched | Leaves the board |

3. In **Ready**, use **Request driver**. The card then shows: Finding a driver, Driver on the way, Collected, Out for delivery.

Good to know:

- Tap the screen once after opening the app so the alarm can sound.
- Orders already waiting when the app opens do not set off the alarm.
- A new order older than 15 minutes gets an amber border.
- The board refreshes every 10 seconds. Offline, changes are paused.
- **Request driver** needs the store's pickup address, a delivery address, and an order from one store only.

## Selling at the till

![Till sale workflow](images/workflow-till-sale.png)

![Till screens](images/screens-till.png)

1. **Open the till.** Enter the till name and the counted cash float. Use a different name on each device.
2. **Add products.** Tap, search, or scan a barcode with the camera or a scanner. The code must match the product SKU.
3. **Adjust if needed.** Change quantity, add a discount or customer, add an open item, or **Park** the sale and resume it later.
4. **Charge.** Use cash, card, EFT or 1145 Pay, or split between them.
   - Card: take it on your card machine first, then add it.
   - 1145 Pay: show the QR code. It completes by itself when paid. The minimum is R5.
   - Only cash gives change.
5. **Complete sale**, then print or share the receipt.

Discounts over the store's cashier limit (10% unless changed) need a manager or operator. VAT shows only if the store is VAT registered.

## Shift and cash-up

![Shift workflow](images/workflow-shift.png)

![Cash-up screens](images/screens-cashup.png)

1. Tap the till name at the top of **Sell** to open the shift.
2. **Report** is the X report: figures so far.
3. **Cash in/out** records money added or removed, with a reason.
4. **Close**: count all cash, including the float, and close the shift.
5. The Z report shows Balanced, Over or Short. Share it if needed.

**Till sales** also has Day summary, Shifts and Settings (VAT number, receipt text, cashier discount limit, open items).

## Refunds and voids

![Refund workflow](images/workflow-refund.png)

Open the sale in **Till sales**.

| | Void | Refund |
| --- | --- | --- |
| Use for | A whole sale rung up by mistake | Returned items, all or some |
| Shift | The sale's own shift must be open | A shift must be open on this till |
| Not possible | After a refund, or if paid with 1145 Pay | When nothing is left to refund |
| Money back | Not recorded as a refund | Cash, card or EFT |

Both need a reason and an owner, manager or operator. A refund can put the stock back.

## 1145 Pay requests

In **Pay**, enter an amount, what it is for and when the link expires (30 minutes to 7 days), then share the link or show the QR code. The request turns to **Paid** only after payment is confirmed. "Paid after cancelling" means the customer needs a refund.

## Stock

Lowest stock is listed first. Change the count, choose a reason (delivery received, stock count, damaged or lost, customer return, other) and save. Every change is kept, including till sales.

## Insights, AI and team

![Manage screens](images/screens-manage.png)

- **Insights:** sales, orders, customers, products and stock for 7, 30 or 90 days, or 12 months.
- **Ask 1145 AI:** answers from your store's own figures and drafts product text. Nothing is published until you approve it.
- **Team:** add staff by email and choose a role. New people receive a temporary password. You can suspend access or resend the invitation.

## Common problems

| Problem | What to do |
| --- | --- |
| "Not linked to a store" | Ask the owner to add you under Team |
| A tab is missing | Your role or the store's features do not include it |
| No alarm | Tap the screen once, and check the bell is on |
| "A shift is already open" | Carry on with it or close it, or use another till name |
| Cannot complete a sale | Check the connection. The cart is kept on the device |
| No Request driver button | Add the pickup address. Check the order has a delivery address |
| Barcode not found | Set the product SKU to that barcode |

## Technical reference

| Area | Location |
| --- | --- |
| Entry point | [orders.html](../../../orders.html), [src/console-app/main.tsx](../../../src/console-app/main.tsx) |
| Menu and tabs | [ConsoleShell.tsx](../../../src/components/merchant/console/ConsoleShell.tsx) |
| Order board | [MerchantOrderConsole.tsx](../../../src/components/merchant/dashboard/MerchantOrderConsole.tsx) |
| Alarm | [useOrderAlarm.ts](../../../src/hooks/useOrderAlarm.ts) |
| Till | [src/components/merchant/console/pos/](../../../src/components/merchant/console/pos), [pos.ts](../../../src/services/pos.ts) |
| Till database rules | [20261120090000_merchant_pos.sql](../../../supabase/migrations/20261120090000_merchant_pos.sql) |
| Roles | [20261022100000_staff_roles_v2.sql](../../../supabase/migrations/20261022100000_staff_roles_v2.sql) |
| Android | `android-orders/`, build config [vite.orders.config.ts](../../../vite.orders.config.ts) |

Build, then open in Android Studio:

```bash
npm run orders:sync
```

```bash
npm run orders:open
```

Tests (all suites, including the till):

```bash
npm test
```

**Known limits:** there is no offline selling. The app does not register for push notifications, so it must be open to alert staff. There is no iOS build.
