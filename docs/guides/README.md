# 1145 app guides

One guide per app, each with workflow diagrams and screenshots.

| App | For | Guide |
| --- | --- | --- |
| 1145 | Customers: shop, ride, eat, send, pay | [Open](1145/README.md) |
| 1145 POS | Stores: online orders, till, stock, payments | [Open](1145-orders/README.md) |
| 1145 Fulfilment | Warehouse teams, dispatchers and business shippers | [Open](1145-logistics/README.md) |
| 1145 Driver | Drivers: trips, deliveries, planned routes | [Open](1145-driver/README.md) |

PDF copies of each guide are in [pdf/](pdf).

All four use one 1145 account per person and one Supabase backend. What a person can open depends on their role.

## How the apps work together

| Something happens in | It shows up in |
| --- | --- |
| 1145: a paid store order | 1145 POS, in the New column |
| 1145: a ride request | 1145 Driver, as a passenger offer |
| 1145: a food order the eatery starts preparing | 1145 Driver, as a food offer |
| 1145: an express or same-day parcel | 1145 Fulfilment (Dispatch) and 1145 Driver |
| 1145: a next-day or economy parcel | 1145 Fulfilment, to plan onto a route |
| 1145 POS: Request driver | 1145 Driver, as a delivery offer, and 1145 Fulfilment |
| 1145 POS: a 1145 Pay request | 1145, when the customer scans the code |
| 1145 Fulfilment: a dispatched route | 1145 Driver, under My Route |
| 1145 Driver: progress and proof | Customer tracking and 1145 Fulfilment |

## About the images

- Taken on 23 November 2026 from builds of the `production` branch at commit `9710e26` (the 1145 images also include the product pricing fix), running locally.
- All names, orders, amounts and tracking numbers are made up. No live account or customer data was used.
- Maps show "Map preview unavailable" because the capture had no connection to Google Maps.
- In the diagrams: dark = start or end, white = step, blue = checked by the server, yellow dashed = decision, red = stopped or needs attention.
