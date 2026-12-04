# 1145 Fulfilment 2.0 — Master implementation specification

**Status:** Proposed incremental upgrade | **Audit basis:** 1145-fulfilment-audit.tar.gz | **Date:** 2 December 2026

## 1. Mandate and boundaries
Evolve the existing logistics console into an integrated transportation, warehouse and order fulfilment operating system. Preserve application ID `io.lifestyle1145.logistics`, existing accounts, tracking numbers, shipments, routes, billing, integrations and permissions. Do not create a parallel logistics backend. The supplied archive is an Android wrapper with compiled frontend bundles; original source, database migrations, RLS, RPC bodies, workers and live environment are not available. All backend guarantees below are requirements, not verified properties. No production changes have been made.

## 2. Static audit and evidence register
| Evidence in archive | Observed capability | Action |
|---|---|---|
| app/build.gradle | v1.0.2/code 3; R8 and resource shrinking enabled | Preserve release optimisation and signing identity |
| variables.gradle | min SDK 24; compile/target 36 | Preserve compatibility; test actual devices |
| capacitor.config.json | 1145 Fulfilment, dist-logistics, android-logistics, #04070f; six-second splash setting | Measure startup and remove unnecessary wait |
| capacitor.plugins.json | 13 plugins including camera, geolocation, push, network, biometrics | Validate native runtime and permissions |
| AndroidManifest.xml | allowBackup=true; camera optional; INTERNET | Restrict sensitive backup; inspect merged manifest |
| res/xml/file_paths.xml | external and cache paths both '.' | Restrict to dedicated export folders |
| OverviewPage, DispatchPage, RoutesPage, RouteDetailPage | Live fleet, assignment, route planning, stop progress | Extend rather than replace |
| ShipmentsPage, ScanPage, PodPanel | Shipment creation, parcel scanning, OTP reset, collection release, proof | Preserve custody and delivery workflows |
| HubsPage, WarehousesPage | Facility management, location codes, barcodes and optional unit capacity | Extend into WMS |
| AccountsPage, CodPage | Accounts, invoices, COD remittance | Preserve financial history; strengthen reconciliation |
| PortalBook, PortalShipments, PortalReports, PortalInvoices | Business bookings, returns, reporting and billing | Add merchant inventory and fulfilment orders |
| TrackPage | Tracking, rescheduling, instructions, rating and returns | Extend privacy-safe tracking passport |
| DevelopersPage, PortalDevelopers | API keys, webhooks, permissions, rate limits, signed webhook guidance | Version contracts and test security |
| SecurityPage, TeamPage, MfaPage | MFA, team roles, retention, audit and privacy tools | Verify server enforcement |

Warehouse location kinds observed: receiving, storage, staging, quarantine, dispatch. Owner can create and activate/deactivate locations; hub operator UI filters to assigned warehouse. Creation uses a UUID and `fulfilment_create_location`; barcode and capacity are displayed. These are useful foundations, not proof of stock ledger or pick/pack implementation. No complete WMS workflow was established from the inspected bundles.

## 3. P0 security and release remediation
- `keystore.properties` is present; do not read or reproduce secrets. Remove it from exports; assess exposure and rotate affected credentials according to signing-key recovery procedures. Never casually replace the Play signing identity.
- Set backup policy to exclude session tokens, private documents, offline queues and operational data; validate Android backup/data extraction rules on supported OS versions.
- Narrow FileProvider paths to explicitly approved directories; test that unrelated files cannot be shared.
- `google-services.json` absent in supplied archive; Gradle conditionally applies Google services. Verify CI injection and end-to-end push delivery before release.
- Verify RLS and RPC authorisation for every role, account and hub. UI filtering and MFA claims are not proof of backend enforcement. Test direct API access, revoked membership, cross-tenant reads/writes and AAL2 requirements.
- Verify public tracking does not expose full recipient details, precise driver location or proof documents; rate-limit token guessing and mutation endpoints. Use scoped, expiring action tokens for changes/returns.
- API keys: hash at rest, display once, scoped permissions, revocation, expiry, quotas. Webhooks: HMAC verification, timestamp window, event ID deduplication, retry and dead-letter queue; validate destinations against SSRF and private IPs.
- COD and invoice transitions: server-derived amounts, immutable journal, independent approval for adjustments, idempotency and bank reconciliation. Do not infer payment from client success screens.
- Gate release on security tests, signed build, regression suite, backup/restore drill and production rollback plan.

## 4. Existing integration contracts to preserve
Observed table references: `shipments`, `shipment_events`, `delivery_jobs`, `delivery_routes`, `route_stops`, `driver_locations`, `drivers`, `fleets`, `vehicles`, `logistics_hubs`, `fulfilment_locations`, `logistics_members`, `logistics_accounts`, `logistics_invoices`, `logistics_invoice_lines`, `cod_collections`, `logistics_api_keys`, `logistics_webhooks`, `logistics_webhook_deliveries`, `logistics_settings`, `logistics_audit_log`, `logistics_pod`.

Observed RPC references: `fulfilment_create_location`, `fulfilment_set_location_active`, `logistics_scan_piece`, `pudo_release`, `logistics_assign_job`, `quote_parcel`, `portal_book_shipment`, `portal_cancel_shipment`, `portal_request_return`, `recipient_request_return`, `recipient_update_delivery`, `track_shipment`, `logistics_remit_cod`, `logistics_generate_invoices`, `logistics_set_invoice_status`, `logistics_reset_otp`, `logistics_review_shipment`, `logistics_staff_return`, `logistics_account_standing`, `logistics_list_members`, `logistics_upsert_member`, `logistics_find_personal_data`, `logistics_erase_personal_data`, `logistics_storage_purge`, `logistics_eta_accuracy`, `portal_update_account_settings`. Edge function reference: `logistics-invoice-email`; storage reference: `delivery-proofs`. Inventory these contracts and inspect definitions before altering them. Preserve existing signatures or supply versioned adapters.

## 5. Target architecture
Keep React/Capacitor frontend and Supabase/PostgreSQL integration, subject to source confirmation. Use PostgreSQL as authority for inventory, custody and finance. Add bounded WMS, OMS, TMS, network orchestration, billing and intelligence domains. PostGIS supports geographic queries; durable workers handle routing, forecasting, notifications and integrations. Use transactional outbox, versioned events and idempotent consumers. Realtime is a UI refresh channel, not a transaction guarantee. Use encrypted offline storage for authorised tasks; never allow offline stock counts to overwrite authoritative balances.

## 6. Roles and navigation
Retain owner, hub operator and existing membership roles; discover actual role enumeration before migration. Add explicit warehouse receiver, picker, packer, inventory controller, dispatcher, fleet manager, driver, merchant, finance reviewer, collection-point operator and read-only auditor capabilities. Scope every permission to organisation/account/hub/assignment as appropriate. Separation of duties for stock adjustments, refunds and COD reconciliation.

Mobile workspaces: Today, Shipments, Warehouse, Tasks, Business; contextual scan action. Merchant: Overview, Inventory, Orders, Storage, Billing. Driver: assigned jobs, route, scan, proof, earnings, incidents. Customer: Ship, Track, Collect, Return. Desktop control tower: live operations, exceptions, inventory, network and finance. Do not duplicate existing driver app; integrate via shared contracts after inspection.

## 7. Warehouse management system (P0/P1)
| Workflow | Implementation | Acceptance |
|---|---|---|
| Inbound | ASN/PO, dock appointment, expected quantities, carton and SKU scan, condition evidence | Partial, excess and damaged receipt produce explicit discrepancies |
| Putaway | Recommend eligible bin by capacity, compatibility, turnover and restrictions | Wrong/inactive/full bin rejected server-side |
| Inventory | Owner/SKU/location/lot/serial/status ledger; available, reserved, quarantine | Concurrent reservations cannot oversell |
| Picking | Single, batch, wave, zone tasks; FIFO/FEFO where applicable | Wrong SKU/lot scan rejected; shortages escalated |
| Packing | Verify picked items, packaging, weight, labels and parcel mapping | No dispatch until required verification complete |
| Dispatch | Stage parcels, manifest, carrier handover, custody event | Each piece accounted for; repeated scan idempotent |
| Transfers | Source reservation, transit custody, destination receipt | In-transit stock cannot be sold twice |
| Counts | Blind cycle counts, recount and approved adjustments | Variances traceable to authorisation and ledger |
| Returns | RMA, inspect, quarantine, restock, repair or disposal | Refund independent of restock; evidence retained |
| Billing | Storage occupancy, receiving, pick/pack, materials and handling | Reproducible invoice from versioned tariff and usage events |

Support base units and explicit conversion, batch expiry, serial uniqueness, storage temperature requirements, weight/volume capacity and hazardous cargo restrictions. Never treat optional unit capacity as universal physical capacity. No silent negative stock. Stock adjustment requires reason, evidence and role-based approval. Use transaction locking and uniqueness constraints to prevent duplicate movement events.

## 8. Order fulfilment and Virtual Warehouse (P1)
Import eligible 1145 Marketplace orders and external channels via adapters. Map merchant SKU to warehouse SKU; quarantine unmapped items. Reserve inventory atomically, choose eligible facility by availability, service promise and total cost, generate fulfilment tasks, link packed parcels to existing shipments. Support split fulfilment, backorders, cancellations, partial shipments and returns. Merchant sees available-to-promise separately from physical stock. Publish inventory changes via outbox; reconcile marketplace quantities periodically. Fulfilled by 1145 designation only when facility, stock and SLA eligibility are verified. Never promise delivery before capacity and stock checks.

## 9. TMS and Smart Load Exchange (P1/P2)
Extend existing route planning and dispatch. Model vehicle payload, volume, dimensions, cargo compatibility, working hours, time windows, pickup-before-delivery, hub capacity and driver eligibility. Use deterministic constrained optimisation (e.g. OR-Tools), not LLM-generated routes. Show cost and SLA trade-offs; dispatcher approves material reroutes. Freeze completed stops. Replan on delay or breakdown without duplicating jobs. Offer return-load matches only to authorised operators with verified spare capacity, agreed pricing and insurance. Support multi-leg shipments and transfer manifests. Acceptance: infeasible loads rejected, route revision auditable, failed stops rescheduled without duplicate billing.

## 10. Fulfilment Mesh and Warehouse Space Exchange (P2)
Onboard verified independent facilities, fleets and collection points; record contracts, service zones, storage capabilities, tariffs, capacity, hours and compliance documents. Publish available capacity without exposing other tenants' inventory. Reserve space/time atomically with expiry and cancellation rules. Compare total cost and service levels. Support regional hubs, micro-warehouses and community PUDO partners. Pilot with existing infrastructure; do not assume ownership or confirmed partnerships. Disallow unsuitable storage and regulated cargo until approvals exist.

## 11. Customer experience and tracking passport (P1)
Preserve existing tracking, safe-place instructions, rescheduling, return and rating features. Add unified shipment timeline across legs, parcel-level status, estimated delivery window with freshness indicator, notifications and authorised recipient delegation. Support GPS pin, landmark, entrance notes and reusable address code with restricted access. Scan to Ship estimates dimensions and packaging; require verified measurements before final price. Redirect or consolidate only if feasible, disclose fee changes, require confirmation. Proof of delivery supports OTP, signature or authorised photo; do not display OTP publicly. Dispute workflow retains evidence and provides human review.

## 12. AI Supply Chain Autopilot (P2)
Implement read-only intelligence first: daily briefing, demand forecasts, stock redistribution, route exceptions, packaging recommendations, profitability and labour planning. Each recommendation includes evidence, confidence, estimated impact and expiry. Use structured tools with scoped permissions and server validation. Human approval required for procurement, financial settlement, contractual changes and high-impact reroutes. Never allow LLM to write stock balances, release cargo, override safety constraints or decide disciplinary action. Protect against prompt injection in shipment notes and documents. Evaluate forecasts against seasonal baselines; track error, bias and drift. AI Cargo Inspector flags potential damage; human confirms claims. Concierge collects structured shipment requirements, then obtains deterministic quote.

## 13. Digital twin and connected infrastructure (P3)
Start with 2D warehouse map linked to location IDs, occupancy and tasks; extend to 3D only where layouts and measurements are reliable. Show stale data explicitly. Integrate approved RFID, scanners, scales, label printers, temperature sensors and smart lockers through authenticated adapters. Sensor readings do not directly change inventory. Cold-chain excursions trigger quarantine review. Locker access tokens are short-lived and single-use; log handover. Provide manual fallback for hardware failure. Voice picking requires scan confirmation and safe operating procedures.

## 14. Proposed data model (validate against actual schema)
Extend existing hubs/locations/shipments rather than duplicate them. Candidate entities: `fulfilment_skus`, `fulfilment_lots`, `fulfilment_inventory_movements`, `fulfilment_inventory_balances`, `fulfilment_reservations`, `fulfilment_inbounds`, `fulfilment_inbound_lines`, `fulfilment_tasks`, `fulfilment_orders`, `fulfilment_order_lines`, `fulfilment_packages`, `fulfilment_transfers`, `fulfilment_counts`, `fulfilment_returns`, `fulfilment_capacity_offers`, `fulfilment_capacity_bookings`, `fulfilment_tariffs`, `fulfilment_usage_events`, `fulfilment_outbox`, `fulfilment_ai_recommendations`. Names are provisional. All tenant-owned records require ownership scope, timestamps, audit actor and lifecycle state. Quantities use explicit units; money uses integer minor units or fixed precision; timestamps UTC. Immutable movement ledger with derived balances; correction via compensating event. Unique idempotency key scoped to tenant/action. Index tenant, location, SKU, status, time and external reference. No destructive migration before mapping existing records.

## 15. Proposed API contracts
Use existing Supabase RPC patterns or versioned service endpoints. All mutations require authenticated scope, idempotency key and validated state. Return stable error codes (FORBIDDEN, CONFLICT, INVALID_STATE, CAPACITY_EXCEEDED, STOCK_UNAVAILABLE, VALIDATION_ERROR). Never trust client actor, price or quantity-derived totals.
| Operation | Required input | Output / invariant |
|---|---|---|
| receive | inbound line, SKU, lot, qty, location, evidence | receipt ID; ledger movement once |
| putaway | task, source, destination, qty | task state and movement ID |
| reserve | order line, SKU, qty, eligible hubs | reservation ID or shortage |
| pick | task, scanned SKU/lot/bin, qty | verified pick event |
| pack | order, picked lines, weight, dimensions | parcel IDs and labels |
| handover | manifest, parcel scans, recipient/operator proof | custody event and shipment transition |
| count | location, SKU, counted qty, reason | variance proposal, not direct adjustment |
| return | RMA, item, condition, disposition | inspection event and approved next action |
| quote | addresses, service, measured cargo, account | versioned quote, expiry and fee breakdown |
| approve recommendation | recommendation ID, expected version | validated action or conflict |
Events: inventory.received, inventory.reserved, inventory.moved, order.packed, shipment.handed_over, shipment.delivered, return.inspected, invoice.issued. Envelope: event_id, type, version, tenant_id, aggregate_id, occurred_at, correlation_id. Signed webhooks, retries and replay-safe consumers.

## 16. Finance and commercial model
Extend existing accounts, invoices and COD. Separate merchant charges, warehouse earnings, carrier earnings, platform fees, taxes and refunds. Version tariffs and quote snapshots. Usage-based storage and handling billing; daily occupancy snapshots and verified movement events. COD custody: collected, handed in, verified, reconciled, settled; discrepancy queue and dual control. Reconcile provider callbacks and bank references. No duplicate settlement on retry. Proposed subscription pricing from prior concept is unvalidated; keep configurable and disabled until commercial approval. 1145 Pay integration subject to verified payment contracts and authorised partners.

## 17. Ecosystem integration
Marketplace: order and stock sync. Lease: asset movement and returns. Provider: maintenance and parts transport. Ride: only eligible shared fleet infrastructure, subject to vehicle/insurance constraints. Pay: verified payment and settlement events. XIXLV: inventory custody and reconciliation, not guaranteed investment returns. UCoin: eligible rewards only after verified completion; reversals on refunds where rules permit. Social Partners: attribution with fraud controls. Each integration must use explicit contracts, least privilege and replay protection.

## 18. Native Android, offline and UX
Retain 13 configured plugins. Verify camera permission, barcode scanning on low-end devices, geolocation lifecycle, push token rotation, biometric re-auth and network transitions. Request background location only for justified active operations and with required disclosure. Encrypt offline task queue; show pending/synced/conflict states; use server-generated final state and idempotency. Never store sensitive proof in shared cache. Provide large scan controls, haptics, accessible contrast, screen reader labels, low-data mode and multilingual expansion. Measure cold startup; shorten splash if safe. Test min SDK and target SDK devices. Do not modify generated assets directly; rebuild from original source.

## 19. KPI and observability
Proposed pilot targets (not current performance): on-time delivery >=97%; inventory accuracy >=99%; order accuracy >=99%; first-attempt delivery >=95%; duplicate stock/financial postings zero. Define denominators and exclusions: on-time = delivered by promised window / eligible delivered shipments; inventory accuracy = matched counted SKU-location records / counted records; utilisation = occupied eligible capacity / usable capacity by unit; cost per order = attributable costs / fulfilled orders. Track p95 API latency, queue lag, scan sync delay, ETA error, failed delivery reasons, shrinkage, empty kilometres, gross margin and incidents. Dashboard must distinguish observed from forecast. Alerts require owner, severity, escalation and resolution evidence.

## 20. Testing and release gates
Unit: state transitions, pricing, units, permissions, allocation constraints. Integration: actual PostgreSQL transactions, RLS role matrix, concurrent reservation, idempotent retries, webhook signature/replay, COD reconciliation. E2E: merchant order -> receive -> reserve -> pick -> pack -> dispatch -> delivery -> invoice; partial receipt, damage, cancellation, return, failed delivery, offline replay, hub reassignment. Security: cross-tenant access, public tracking enumeration, malicious webhook URL, file sharing, expired credentials, MFA bypass. Load: peak scan bursts and route planning; establish baseline before setting SLO. Android: permission denial, process death, background restrictions, network loss and release R8 build. Acceptance: no regression of existing shipment/portal/billing workflows, zero critical security defects, reconciled stock and finance, tested rollback.

## 21. Migration and phased implementation
0 (2–3 weeks indicative): obtain source, schema and CI; map contracts; fix P0 security; snapshot staging; regression baseline.
1 (4–6 weeks): WMS ledger, inbound, locations, tasks, counts; feature flag by pilot hub; reconcile opening stock with physical count.
2 (4–6 weeks): OMS, merchant inventory, pick/pack/dispatch, returns, billing, Virtual Warehouse; shadow allocations before enabling.
3 (4–6 weeks): TMS optimisation, multi-leg custody, capacity exchange, customer tracking improvements.
4 (4–6 weeks): AI read-only recommendations, Scan to Ship, forecasting and cargo inspection; evaluate before controlled actions.
5 (ongoing): digital twin, IoT, lockers, enterprise integrations. Each phase requires acceptance tests and owner sign-off. Use additive migrations, backfill in batches, dual-read comparisons, feature flags and reversible deployment. Never roll back committed ledger history by deleting records; compensate and reconcile.

## 22. Mbombela pilot and operational readiness
Proposed 90-day pilot: two partner warehouses, five collection points, twenty drivers, three fleet partners, thirty merchants, one hundred pallet positions and 1,000 monthly deliveries. These are planning assumptions, not confirmed supply or demand. Begin with one controlled warehouse and a small merchant cohort; expand only after stock accuracy, safety and reconciliation gates. Train operators, document receiving/dispatch SOPs, incident escalation, manual fallback, insurance and service agreements. Review weekly costs, SLA and customer feedback. Applicable South African requirements include POPIA, road traffic, occupational safety, consumer protection, customs and payment rules; obtain qualified review before regulated cargo, cross-border or financial services.

## 23. Outstanding inputs and definition of done
Obtain original frontend and package lock, Capacitor source config, Supabase migrations/RLS/RPC/storage policies, Edge Functions, route solver, driver app contracts, payment webhooks, CI/CD and staging access. Do not copy signing credentials into audit packages. The upgrade is done only when existing workflows pass regression, warehouse and transportation operations reconcile end-to-end, permissions are verified, operators are trained and release gates are signed off. No live testing, legal certification or implementation has been performed in this audit.
