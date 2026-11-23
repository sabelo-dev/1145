# 1145

The customer app: shop, order food, book rides, send parcels, pay stores and earn UCoin.

- **Who uses it:** customers. The same website also hosts the merchant, admin and influencer dashboards, which are not covered here.
- **Where:** [1145.io](https://1145.io), or the Android app from [1145.io/downloads](https://1145.io/downloads). iPhone: TestFlight, shown as "coming soon" until its link is set.
- **App ID:** `io.lifestyle1145.app`. **Android version:** 1.0.4.

**Contents:** [Getting started](#getting-started) · [Shop](#buying-from-a-store) · [Ride](#booking-a-ride) · [Eat](#ordering-food) · [Send](#sending-a-parcel) · [Pay and Wallet](#1145-pay-and-wallet) · [Other services](#other-services) · [Account](#your-account) · [Technical reference](#technical-reference) · [Known issues](#known-issues)

## Getting started

![Getting started screens](images/screens-start.png)

1. Open 1145 and choose **Account**.
2. Create an account with email, Google or Facebook, and choose what you are joining as. Customers choose **Shopper**.
3. Verify your email. Rides, food checkout, the wallet and the dashboard need a verified email.
4. Use the bottom bar: **Home, Ride, Pay, Shop, Account**. Everything else is under **Services**.

You can browse the shop, eateries and services, and track a parcel, without signing in. The account you sign in with decides where you land: shoppers go to the customer dashboard, store owners, drivers, influencers and admins go to theirs.

## Buying from a store

![Buying workflow](images/workflow-shop.png)

![Buying screens](images/screens-shop.png)

1. Find a product in **Shop**, or on a store page.
2. Choose any option, such as a size, and add it to the cart.
3. At checkout, confirm the address. Add a promo code or use UCoin if you have them.
4. Pay by card, Instant EFT, Masterpass, Mobicred or SnapScan through PayFast. If UCoin covers the whole order, PayFast is skipped.
5. Follow the order in **My Orders**.

| You want to | When |
| --- | --- |
| Cancel | While the order is unpaid and pending |
| Request a refund | Once paid, before delivery |
| Request a return | Up to 30 days after delivery |

The store or an admin decides refund and return requests.

## Booking a ride

![Ride workflow](images/workflow-ride.png)

![Ride screens](images/screens-ride.png)

1. Enter the pickup (filled from your location) and where to. If nothing is suggested, type the place or paste "latitude, longitude".
2. Choose a vehicle. Each shows its fare, and any busy-time multiplier is shown before you confirm.
3. Choose **Wallet, Card or Cash**, then **Confirm & Request Ride**.
4. 1145 offers the trip to up to 10 of the nearest drivers within 5 km, then 10 km, then 15 km. Each has 45 seconds to answer.
5. Once accepted, you see the driver, car, registration and arrival time, updated every 30 seconds.
6. Rate the trip at the end.

During the trip you can **Share Trip**, call the driver, or press the red **SOS** button. You can cancel until the driver arrives. If no driver is found, use **Search Again**.

## Ordering food

![Food workflow](images/workflow-food.png)

![Food screens](images/screens-food.png)

1. Open **Eat** and choose an eatery that is taking orders.
2. Fill the basket. Each eatery sets its delivery fee and minimum order.
3. Enter the delivery address. If the eatery has delivery areas, 1145 checks the address first.
4. Pay with PayFast or UCoin.
5. Follow the order: sent, being prepared, ready, on its way, delivered.

You can cancel until the eatery starts preparing. If the eatery declines a paid order, the payment is marked for refund.

## Sending a parcel

![Parcel workflow](images/workflow-parcel.png)

![Parcel screens](images/screens-parcel.png)

1. Open **Send**. Choose both addresses from the suggestions so the trip can be priced.
2. Choose the door, or a pickup point or locker (20% cheaper, not for Express).
3. Choose a size and speed:

| Size | Up to | | Speed | Delivered |
| --- | --- | --- | --- | --- |
| Small | 2 kg | | Express | Within about 2 hours |
| Medium | 5 kg | | Same day | By tonight |
| Large | 15 kg | | Next day | Tomorrow |
| Extra large | 30 kg | | Economy | 2 to 3 days |

4. Book. You get a tracking number (`LX…`) and a 4-digit handover code, which is also sent to the recipient by SMS.
5. Pay from your 1145 Wallet, or pay the driver on collection.

The longest trip is 400 km. Cancelling is free until collection, and wallet payments are refunded. Next-day and economy deliveries can be booked for morning, afternoon or evening.

Recipients can track without an account, and change delivery instructions, reschedule or rate by confirming the last 4 digits of their phone.

## 1145 Pay and Wallet

![1145 Pay workflow](images/workflow-pay.png)

![1145 Pay screens](images/screens-pay.png)

1. Press **Pay**, then scan the store's QR code or paste its link. Your phone camera works too.
2. Check the store name and amount.
3. Choose UCoin, a saved card, or PayFast. PayFast needs no account.

10 UCoin is worth R1. The Wallet holds your rand balance, UCoin, saved cards and bank accounts, with **Deposit**, **Send** and **Withdraw**. Card details stay with PayFast.

## Other services

| Service | Route | What it does |
| --- | --- | --- |
| Hire a pro | `/hire` | Fixed-price services from approved providers |
| Stay | `/stays` | Book hotels, lodges and rentals |
| Lease | `/lease/marketplace` | Rent-to-own, based on your 1145 score |
| Auctions | `/auctions` | Register and bid |
| UCoin market | `/ucoin-market` | Spend and trade UCoin |
| Founders Pass | `/founders` | Once-off numbered membership |
| Earn | `/services` | Drive, sell, offer a service, list an eatery, create |

## Your account

**Account** has: Dashboard, My Orders, Wishlist, Auction Watchlist, Addresses, Profile, Reviews, Messages, Wallet & Payments, Social Rewards, Notifications, Support, My Leases, My Rides, My Stays and Settings.

To delete your account, use Settings or Profile. The request is recorded and you are signed out.

## Technical reference

| Area | Location |
| --- | --- |
| Routes | [src/App.tsx](../../../src/App.tsx) |
| Prices | The stored price is what customers see and pay, before VAT. The 5% fee (or the merchant's own rate) is added once, when a product is created ([pricingMarkup.ts](../../../src/utils/pricingMarkup.ts)). Shop and server share [unitPrice.ts](../../../supabase/functions/_shared/unitPrice.ts) |
| Account and roles | [src/contexts/AuthContext.tsx](../../../src/contexts/AuthContext.tsx) |
| Checkout | [CheckoutForm.tsx](../../../src/components/checkout/CheckoutForm.tsx), function `payfast-payment`, confirmation `payfast-itn` |
| Rides | [src/pages/rides/](../../../src/pages/rides), [rideDispatchService.ts](../../../src/services/rideDispatchService.ts), function `ride-arrival` |
| Food | [src/pages/food/](../../../src/pages/food), [food.ts](../../../src/services/food.ts) |
| Parcels | [PackageSendPage.tsx](../../../src/pages/PackageSendPage.tsx), `quote_parcel`, `book_parcel` |
| 1145 Pay | [PayHubPage.tsx](../../../src/pages/PayHubPage.tsx), [PayRequestPage.tsx](../../../src/pages/PayRequestPage.tsx), function `merchant-payment-request` |
| Wallet | [src/pages/wallet/](../../../src/pages/wallet), functions `fintech-*` |
| Android | `android/`. Release steps: [MOBILE_RELEASE.md](../../../MOBILE_RELEASE.md) |

```bash
npm run dev
```

```bash
npm run build
```

## Known issues

Found in the code while writing this guide. None has been tested against the live system.

- **Ride payment.** The chosen payment method is saved on the ride, but I found no code that charges the wallet or card when a trip ends.
- **Trip PIN is not used.** `TripPinVerification.tsx` exists but no page shows it.
- **Arrival text typo.** The traffic delay on the ride page shows "?" where a separator should be.
- **Camera scanning** in the browser needs BarcodeDetector. Where it is missing, the page asks you to use the phone camera or paste the link.
