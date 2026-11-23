# 1145 Driver

The driver app: go online, accept passenger trips and deliveries, run planned routes and prove each delivery.

- **Who uses it:** approved drivers of cars, vans, scooters, motorcycles, bicycles and trucks.
- **Where:** Android app. It also runs as an installable web app, but reliable background location needs the Android app.
- **App ID:** `io.lifestyle1145.driver`. **Android version:** 1.0.2.

**Contents:** [Becoming a driver](#becoming-a-driver) · [Going online](#going-online) · [Offers](#offers) · [Passenger trips](#passenger-trips) · [Deliveries](#deliveries) · [My Route](#planned-routes-my-route) · [Safety](#safety) · [Menu](#menu) · [Problems](#common-problems) · [Technical reference](#technical-reference)

## Becoming a driver

![Joining workflow](images/workflow-join.png)

![Joining screens](images/screens-join.png)

1. Create a driver account, or sign in with your 1145 account and apply.
2. Complete the six steps: personal, ID document, driver's licence, vehicle, selfie, banking and agreements.
3. Wait for approval. Until then your status is **Pending**.
4. Under **Verification**, add your vehicle and its owner, and upload the four documents: PrDP, operating licence, roadworthy certificate and vehicle insurance. Gauteng drivers record their operating licence through their GPTRIS application.
5. Under **Services I accept**, choose passenger trips, food, parcels, or any mix.

| Vehicle | Passengers | Food and parcels |
| --- | :-: | :-: |
| Verified car or passenger van | Yes | Yes |
| Scooter, motorcycle, bicycle, truck | No | Yes |

Your phone is linked to your account the first time you go online. You are warned 14 days before a document expires.

## Going online

![Going online workflow](images/workflow-online.png)

![Online screens](images/screens-online.png)

1. Allow location, camera and notifications.
2. Press **Go Online** and take the selfie with the pose shown. No hat, sunglasses or mask.
3. Keep location on. Positions older than 90 seconds do not count for offers.
4. Answer random selfie requests within 10 minutes, or you are taken offline. Pull over first. They come only when you have no passenger or parcel.
5. Press **Go Offline** to stop. Location sharing stops too.

You can be online on one device at a time, and a vehicle can be online with one driver at a time.

| Status | Meaning |
| --- | --- |
| Pending | Application in review |
| Offline | Not receiving offers |
| Available | Online, can receive offers |
| Busy | On a job |
| Suspended | Read the message on Overview, for example an expired document |

## Offers

![Offer workflow](images/workflow-offer.png)

The card at the top of every screen shows pickup, drop-off, distance to pickup, the amount and a 45-second countdown. Press **Accept** or **Decline**. The first driver to accept gets the job. Requests start within 5 km of the pickup, then 10 km, then 15 km. An offer you decline or miss is not sent to you again.

## Passenger trips

![Trip workflow](images/workflow-ride.png)

![Trip screens](images/screens-ride.png)

1. **Drive to Pickup**, using **Navigate** for directions.
2. **At Pickup** tells the passenger you have arrived.
3. **Start Trip** when the passenger is in the vehicle.
4. **Complete Trip** at the drop-off.

You can cancel until you start the trip.

## Deliveries

![Delivery workflow](images/workflow-delivery.png)

![Delivery and route screens](images/screens-delivery.png)

1. **Active Deliveries > Pick Up** when you have the parcel.
2. **Start Delivery**, then navigate to the drop-off.
3. **Complete Delivery** with proof. If the parcel needs a code, only the recipient's 4-digit code will do. Otherwise use a photo or signature.
4. If you cannot deliver, press **Can't deliver** and choose the reason. Dispatch re-schedules it.

Five wrong codes lock the parcel. Call dispatch for a new one.

## Planned routes (My Route)

![Route workflow](images/workflow-route.png)

1. Dispatch sends a route. Open **My Route** and start it.
2. Drive to each stop. Arrival is marked by itself within about 100 m, or press the button.
3. **Scan** every box. If you count by hand instead, that is recorded.
4. Press **Delivered** and add the name, code or photo, or **Can't deliver** with a reason.
5. Collect any cash shown, and hand it in at the hub.

No signal? Carry on. Actions are saved with their real time and sent when you are back online.

Routed stops pay R12 per delivery, R5 per pickup and R4 per km from the previous stop.

## Safety

The red button in the header is the panic button, on every screen. Only you may drive on your account. Staff review selfies, and a mismatch freezes the account while it is investigated. See [DRIVER_IDENTITY_VERIFICATION.md](../../../DRIVER_IDENTITY_VERIFICATION.md).

## Menu

| Item | Use |
| --- | --- |
| Overview | Status, today's work and rating |
| Nearby requests | Offers |
| Services I accept | Choose your work |
| My Route | Planned routes |
| Ride Requests | Current trip |
| Ride History, Ride Analytics | Past trips and figures |
| Active Deliveries | Current deliveries |
| Zone Compliance | Operating-zone status |
| UCoin Rewards | Rewards |
| My Analytics | Last 7 days |
| Verification | Documents, vehicle, device |
| Settings | Profile and vehicle |
| Smart Matching, Available Jobs, Live Tracking | Short notes only. Offers now appear at the top of every screen |

## Common problems

| Problem | What to do |
| --- | --- |
| Cannot go online | Read the message: pending, suspended, documents, vehicle, or device |
| "Waiting for approval" on a new phone | One change is allowed. A second within 30 days needs staff approval |
| "Online on another device" | Go offline there first |
| No offers | Check status is Available, location is sharing, and services are on |
| No passenger offers | Your vehicle must be verified as a car or passenger van |
| Offer already taken | Another driver accepted first, or it expired |
| Camera will not open | Allow camera access for 1145 |
| Suspended | Renew the expired document under Verification, or contact support |

## Technical reference

| Area | Location |
| --- | --- |
| Entry point | [driver.html](../../../driver.html), [src/driver-app/main.tsx](../../../src/driver-app/main.tsx) |
| Dashboard | [DriverDashboard.tsx](../../../src/components/driver/DriverDashboard.tsx) |
| Offers | [DriverNearbyOffers.tsx](../../../src/components/driver/DriverNearbyOffers.tsx), [nearbyDispatch.ts](../../../src/services/nearbyDispatch.ts) |
| Dispatch rules | [20261022120000_driver_nearby_dispatch.sql](../../../supabase/migrations/20261022120000_driver_nearby_dispatch.sql), [20261022130000_driver_service_preferences.sql](../../../supabase/migrations/20261022130000_driver_service_preferences.sql) |
| Online session and selfies | [useDriverSession.ts](../../../src/hooks/useDriverSession.ts), [driverVerificationService.ts](../../../src/services/driverVerificationService.ts) |
| Routes and offline queue | [DriverRouteRun.tsx](../../../src/components/driver/DriverRouteRun.tsx), [routeOfflineQueue.ts](../../../src/components/driver/routeOfflineQueue.ts) |
| Android | `android-driver/`, build config [vite.driver.config.ts](../../../vite.driver.config.ts) |
| Server rollout | [driver-app-rollout.md](../../driver-app-rollout.md) |

```bash
npm run driver:sync
```

```bash
npm run driver:open
```

```bash
npm run test:dispatch
```

## Known issues

Found in the code while writing this guide. None has been tested on a live driver account.

- **No earnings or cash-out screen.** `DriverCashout`, `DriverEarningsBreakdown` and `DriverTierCard` exist but nothing shows them.
- **UCoin value differs.** The UCoin screen says 1 UCoin = 1 mg gold, while 1145 Pay uses R0.10 each.
- **Push** needs `android-driver/app/google-services.json`. It is missing on the machine this guide was written on, and an app built without it shows offers only while it is open.
- **Notification text typo.** The offer notification shows "?" between the pickup address and the distance.
- **Registration text** says "delivery driver", although the app covers passenger trips too.
