# 1145 Fulfilment

The operations app: book shipments, plan and dispatch routes, scan parcels, configure warehouse locations, control cash and bill business customers.

| Surface | Path | Who |
| --- | --- | --- |
| Operations console | `/` | Logistics staff |
| Business portal | `/portal` | Business shippers |
| Public tracking | `/track` | Anyone with a tracking number |

- **Where:** its own website, planned as `logistics.1145.io`, and an Android app.
- **App ID:** `io.lifestyle1145.logistics`. **Android version:** 1.0.0.

**Contents:** [Getting in](#getting-in) · [Roles](#roles) · [Shipments](#booking-and-following-shipments) · [Routes](#planned-routes) · [Dispatch](#on-demand-dispatch) · [Hubs](#hub-scanning-and-collection-points) · [Cash](#cash-on-delivery) · [Business accounts](#business-accounts-and-portal) · [Tracking](#public-tracking) · [Security](#security) · [Problems](#common-problems) · [Technical reference](#technical-reference)

## Getting in

1. Sign in with a 1145 account. Platform admins are owners automatically.
2. Owners add others under **Team**. Each person needs a 1145 account first.
3. If two-factor is required, set it up at the first sign-in.
4. Add at least one hub before planning routes.

People linked only to a business account are taken to the portal.

## Roles

| Role | Can do |
| --- | --- |
| Owner | Everything, including Team, Business accounts and Developers |
| Dispatcher | Shipments, routes, dispatch, cash hand-ins |
| Fleet manager | Vehicles, fleets, hubs |
| Hub operator | Book shipments, scan at the hub, record cash hand-ins |
| Viewer | Look only |

## Booking and following shipments

![Shipment life](images/workflow-lifecycle.png)

![Booking screens](images/screens-book.png)

1. **Shipments > New shipment**, or **Import** a CSV.
2. Fill in collection, delivery, service, parcels and any cash to collect.
3. The shipment gets an `LX…` number. Print its 100×150 mm label, one per box.
4. Open a shipment for its timeline, proof of delivery and actions: scan in at hub, flag exception, return, cancel, or issue a new delivery code.

| Service | Promise |
| --- | --- |
| Express | 2 hours |
| Same day | Same day |
| Next day | Next day, optional time window |
| Standard | 2 to 3 days, optional time window |

Windows are morning (08:00 to 12:00), afternoon (12:00 to 17:00) and evening (17:00 to 20:00). Parcels at or above the high-value limits are held until someone other than the booker approves them.

## Planned routes

![Route workflow](images/workflow-route.png)

![Route screens](images/screens-route.png)

1. **Routes > Plan my day.** Set the date, start time, hub, most stops and load, then **Preview**.
2. Check the preview, then **Create routes**. To plan by hand, select shipments and choose **Plan route**.
3. Open a route to optimise it, reorder stops or change the driver.
4. **Dispatch** it. The driver sees it under **My Route** in 1145 Driver.
5. Follow the stops, arrival times and proof as they come in.

A delivery can never be moved ahead of its pickup.

## On-demand dispatch

![Dispatch workflow](images/workflow-dispatch.png)

**Dispatch** lists store orders, and express and same-day parcels, that have no driver, plus failed jobs. 1145 offers them to nearby drivers by itself. You can also use **Auto-assign** within a distance, or choose a driver.

## Warehouse locations

Owners can register a warehouse under **Hubs** and open **Warehouses** to add
a receiving area, storage bin, staging area, quarantine area or dispatch bay.
Use a distinct location code within the warehouse. Set an optional unit capacity.
Each location shows a barcode. Hub operators can see locations at their assigned
warehouse. Owners can activate or deactivate locations.

## Hub scanning and collection points

![Hub workflow](images/workflow-hub.png)

1. Open **Scan station**, choose what you are doing and the hub.
2. Scan with a USB or Bluetooth scanner, use the camera, or type the number.
3. A shipment with several boxes moves to the hub only when every box has been scanned.

Hubs that are pickup points or lockers and marked public are offered to customers. They get an SMS with a code and a collect-by date, 7 days on. Use **Hand over to customer** with the code and their name.

## Cash on delivery

![Cash workflow](images/workflow-cod.png)

**Cash on delivery** shows what each driver holds and flags anything held over 24 hours. **Record hand-in** needs a deposit reference.

## Business accounts and portal

![Billing workflow](images/workflow-business.png)

![Console control screens](images/screens-manage.png)

Owners set payment terms, credit limit and discount. Invoices include 15% VAT and are drafted on the 1st, or on demand. Reminders go out 1, 7 and 14 days overdue, and the account goes on hold after 30 days. These defaults are under **Security > Billing automation**.

![Portal screens](images/screens-portal.png)

| In the portal | User | Admin |
| --- | :-: | :-: |
| Overview, shipments, booking, performance | Yes | Yes |
| Invoices, API keys and webhooks, team, branding | No | Yes |

Businesses can also book through the API. Every status change can be sent to a signed webhook.

## Public tracking

![Phone screens](images/screens-phone.png)

Shows progress, arrival time and how many stops are before yours. It shows no personal details beyond first name and town. The driver's approximate position appears only within 3 stops. With the last 4 digits of their phone, recipients can leave instructions, reschedule up to 7 days ahead, rate, or book a return within 14 days.

## Security

- Two-factor sign-in, which owners can require for everyone.
- Automatic sign-out, 30 minutes by default.
- Audit log of sensitive actions, for owners.
- Five wrong delivery codes lock a parcel until dispatch issues a new one.
- Personal details are removed 90 days after closing by default. Security also handles POPIA access and erasure requests.

## Common problems

| Problem | What to do |
| --- | --- |
| "No access" after sign-in | Ask an owner to add you under Team |
| Cannot dispatch a route | Assign a driver, and check it has stops |
| Shipment will not route | Check its status, whether it is on another route, or awaiting approval |
| Business booking refused | Account is on hold, overdue, or over its limit |
| Shipment not At hub after scanning | Scan its remaining boxes |
| Recipient's code locked | Open the shipment and issue a new code |

## Technical reference

| Area | Location |
| --- | --- |
| Entry point | [apps/logistics/](../../../apps/logistics), [LogisticsApp.tsx](../../../src/logistics/LogisticsApp.tsx) |
| Console, portal | [src/logistics/pages/](../../../src/logistics/pages), [src/logistics/portal/](../../../src/logistics/portal) |
| Roles and statuses | [src/logistics/lib/db.ts](../../../src/logistics/lib/db.ts) |
| Functions | `logistics-dispatch`, `logistics-notify`, `logistics-api`, `logistics-invoice-email`, `logistics-billing-run` |
| Android | `android-logistics/`, build config [vite.logistics.config.ts](../../../vite.logistics.config.ts) |
| Setup and full detail | [apps/logistics/README.md](../../../apps/logistics/README.md) |

```bash
npm run dev:logistics
```

```bash
npm run logistics:sync
```

```bash
bash supabase/tests/logistics/run.sh
```

**Known limits:** camera scanning needs BarcodeDetector (Android app, Chrome) and falls back to typing. The app does not register for push notifications. There is no iOS build.
