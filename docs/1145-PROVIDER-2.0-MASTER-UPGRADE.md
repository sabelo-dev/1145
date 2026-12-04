# 1145 Provider 2.0
## Master upgrade specification | 2 December 2026
Status: proposed, based on static inspection of the supplied Android archive. All new requirements below are proposed, not claims of existing functionality.

## 1. Executive mandate
Transform the existing provider app into a service business operating system. Preserve account identity, listings, packages, briefs, orders, reviews, conversations and financial history. Support digital, appointment-based, field and project services. No destructive migration or production deployment is authorised by this specification.

## 2. Evidence and limitations
| Evidence path | Finding |
|---|---|
| app/build.gradle | io.lifestyle1145.provider, version 1.0.2/code 3; release minification disabled; conditional Google services setup |
| variables.gradle; gradle/wrapper/gradle-wrapper.properties | min SDK 24, compile/target 36; Gradle 8.14.3 |
| build.gradle; app/capacitor.build.gradle | AGP 8.13.0; Java 21 |
| app/src/main/assets/capacitor.config.json | dist-provider; #04070f; mixed content disabled; App, Browser, Keyboard, SplashScreen, StatusBar plugins |
| app/src/main/AndroidManifest.xml | INTERNET permission; backup disabled; non-exported FileProvider; exported launcher |
| app/src/main/res/xml/file_paths.xml | external-path and cache-path expose broad roots to potential URI grants; narrow scope |
| MainActivity.java | minimal BridgeActivity subclass |
| assets/ProviderDashboardPage-Cb7gxdEM.js | profile/listing moderation, packages, briefs, calendar, inbox, orders, earnings, portfolio URLs |
| assets/ServiceOrderPage-BjMYxjcV.js | payment, brief, work, revisions, delivery, acceptance, issues, refunds, attachments, UCoin references |
| assets/serviceMarketplace-CU_YgCZL.js | Supabase service tables, RPCs, service-order-files storage and PayFast initiation |
| keystore.properties | signing password property names present; values not reproduced |

The archive is an Android wrapper plus compiled web build, not the editable frontend repository. No live backend, RLS policies, database migrations, payment webhooks, dependency lockfile or runtime testing were available. Firebase configuration is not present in this archive; native push is not established. Do not infer that unobserved features are absent from the wider ecosystem. Do not edit minified bundles or generated Capacitor Gradle files. Signing credentials should be treated as potentially exposed; rotate passwords and assess signing-key exposure, preserving app update compatibility. No key file was observed in the archive listing.

## 3. Existing integration contracts to preserve
Observed tables: service_categories, service_listings, service_packages, service_orders, service_order_events, service_order_files, service_order_messages, service_payments, service_provider_private, service_provider_profiles, service_reviews. Shared tables referenced include profiles, user_roles, user_notifications, ucoin_wallets, ucoin_transactions, ucoin_earning_rules and ucoin_spending_options.

Observed RPC names: service_submit_provider_profile, service_listing_action, service_provider_action, service_customer_action, service_submit_brief, service_post_message, service_register_file, service_submit_review, service_respond_to_review, service_publish_slot, service_change_slot, service_schedule, service_inbox, service_send_inquiry, service_read_inquiry, service_admin_open_order, pay_purchase_with_ucoin, merchant_my_access, my_app_workspaces. Edge function: payfast-payment. Storage bucket: service-order-files. Names are observed references, not verified signatures or permissions. Inventory actual contracts before changing them.

Preserve existing payment → brief → work → delivery → acceptance lifecycle, including waiting for customer, revisions, cancellation, dispute, full and partial refunds. Keep existing review gates and fixed-scope package semantics. Add service-mode-specific state machines through versioned contracts rather than reinterpret existing status values.

## 4. Experience and navigation
Use existing dark brand foundation; add accessible light mode, scalable text, reduced motion, responsive tablet layouts and consistent design tokens. Bottom navigation: Today, Jobs, Calendar, Inbox, Business. Global action button opens create quote, appointment, listing or expense. Persistent notification centre, workspace switcher and AI assistant. Every screen has loading, empty, error, offline and permission-denied states. Do not hide critical actions behind AI.

| Screen | Requirements | Acceptance |
|---|---|---|
| Today | urgent tasks, next booking, earnings, unread messages, AI brief, availability toggle | all figures traceable; actions open correct job; stale data labelled |
| Jobs | filters by mode/status, search, timeline, assigned staff | no cross-tenant data; existing orders remain visible |
| Job detail | brief, quote, messages, evidence, milestones, payment and support | valid transitions only; duplicate taps cannot duplicate effects |
| Calendar | day/week/month, capacity, travel buffers, reschedule, blackout | simultaneous booking attempts cannot double-book capacity |
| Inbox | unified inquiries and orders, templates, attachment upload, unread counts | unread state reconciles; retry never duplicates messages |
| Business | CRM, catalogue, finance, staff, inventory, growth and compliance | modules gated by role and entitlement |
| Profile | verification, portfolio, service zones, public preview | private contacts never exposed without consent |
| AI assistant | chat/voice, suggested actions, review and approval | consequential actions require confirmation; provenance visible |

## 5. Service execution engine
### 5.1 Service modes
Retain fixed-price digital packages. Add appointment, on-demand field service, quotation-based project, hourly work, remote consultation and recurring maintenance. Each listing declares mode, scope, exclusions, price basis, duration, cancellation terms, coverage and required qualifications. Customer-facing marketplace must render compatible booking flows before enabling a new mode.

### 5.2 Smart calendar and dispatch
Add staff/resource calendars, recurring availability, buffers, leave, capacity, timezone-aware slots (Africa/Johannesburg display), waitlists and rescheduling. Store timestamps in UTC. Reserve slots transactionally with expiry and enforce overlap constraints server-side. Dispatch uses opted-in availability, verified skills, zone, travel estimate and workload. Offer jobs with expiry, allow decline without unsafe incentives; fallback to manual assignment. Location sharing only during active agreed job; stop automatically at completion. Never promise an ETA without a valid estimate.

### 5.3 Quotations and project management
Create itemised labour, material, travel, discount and tax lines; version quotes, expiry, attachments and acceptance. Accepted scope is immutable; changes require customer-approved change orders. Support deposits and milestones only through approved payment arrangements. Record tasks, dependencies, progress, evidence and customer sign-off. Define mode-specific cancellation and refund rules. Acceptance: quote totals computed server-side, expired quotes cannot be accepted, and duplicate acceptance cannot create multiple orders.

### 5.4 Digital proof of work and service passport
Capture before/after photos, checklist, timestamps and optional consented location. Upload to private storage with scoped signed URLs; validate MIME/size, strip unnecessary metadata and scan files. Customer can accept or dispute. Asset-linked service passport records completed work, warranty terms and maintenance reminders; customer controls sharing and export. Evidence is tamper-evident, not a guarantee of authenticity. Acceptance: unauthorised users cannot fetch evidence; failed upload can retry without duplication.

### 5.5 Reverse marketplace and instant expert
Customers post structured requests; eligible providers receive opportunities and submit private quotes. Compare scope, price, credentials and availability; no paid trust-score manipulation. Remote consultation supports appointment and immediate availability, consented video/voice through an approved provider, session status and billing. No recording by default. Acceptance: losing bidders cannot read competing private bids; payment and session records reconcile.

## 6. Business operating system
### CRM
Customer history, consented contact details, tags, notes, follow-up tasks, repeat service reminders and segmentation. Separate operational communication from marketing consent. Export and deletion workflow subject to lawful retention. No unauthorised cross-provider customer access.
### Finance
Show gross sales, platform fees, refunds, taxes where applicable, net earnings, pending/available/paid balances, expenses and profit estimates. Distinguish earned from settled money. Add invoices, receipts, reconciliation exports and payout status. Integrate 1145 Pay only after confirming its actual APIs and payment partner terms. Use immutable ledger entries, verified webhooks, idempotency keys and daily reconciliation. Never trust client-reported payment success. Do not implement unlicensed escrow or lending. Acceptance: duplicate webhook yields one financial effect; refunds and partial refunds reconcile to order and payout.
### Staff and teams
Owner, manager, dispatcher, technician, finance and read-only roles; invitations, skills, shifts, job assignment and activity logs. Provider owner controls membership; revoked access takes effect promptly. Multi-provider projects use explicit participation and contractual allocation; no automatic split payout without partner support.
### Inventory and procurement
Track tools, consumables, stock movements, reorder levels, job material usage and purchase requests. Connect to 1145 Marketplace and Fulfilment through verified interfaces. Stock adjustment is audited; avoid negative stock unless policy permits. Distinguish estimated and actual cost.
### Marketing and storefront
Shareable provider page, portfolio, QR link, service bundles, vouchers, promotions, referral attribution, repeat customer campaigns and content-to-booking links. Use consent, opt-out, rate limits and moderation. Live streaming is a later experiment with reporting and safety controls. Never send campaigns automatically without approved policy.
### Compliance and growth
Verification levels for identity, business, qualifications and insurance; expiry reminders and manual review. Trust score uses explainable verified outcomes with appeal. Corporate contracts, subscriptions, apprenticeships and equipment rental are later modules with separate terms and risk reviews.

## 7. AI intelligence layer
### Business Autopilot
Generate daily brief, draft quotes/invoices, suggest schedule changes, identify overdue jobs, recommend repeat services, draft campaigns and forecast demand. Ground answers in authorised tenant data and show source records. AI is advisory by default. Write operations require typed allowlisted tools, server-side RBAC, validated arguments, preview and explicit confirmation for financial, customer-facing, schedule or access changes. Audit model version, action, approver and result; redact sensitive content. Treat messages, attachments and retrieved content as untrusted. Test prompt injection and cross-tenant leakage. No automatic refunds, payouts, price changes or bulk messages.
### Scan to Service
Customer uploads photo/video or voice description; classify problem, ask clarifying questions, generate editable brief and suggest suitable providers. Confidence and limitations visible. Do not diagnose dangerous electrical, gas or structural faults as safe; advise qualified assistance. Provider confirms actual scope and price. AR preview is optional and labelled illustrative.
### Predictive intelligence
Use historical demand, booking conversion, cancellations and capacity; require sufficient data and compare with simple baselines. Show uncertainty and suppress unreliable forecasts. Avoid discriminatory or opaque ranking; monitor quality and allow manual override. Service reminders derive from confirmed history and manufacturer guidance, not invented diagnoses.

## 8. Technical architecture and migration
Keep Capacitor app ID and signing lineage. Extend existing editable frontend and Supabase backend after confirming actual source architecture. Use server-side transactional functions for order, booking and ledger changes; background workers for notifications, media processing and AI tasks. PostGIS is proposed for spatial queries; verify extension availability. Use private object storage and short-lived signed URLs. Feature flags per provider, region and service mode; API compatibility for existing mobile releases.

Proposed logical entities (not confirmed tables): provider_workspaces, workspace_members, provider_resources, service_availability, booking_reservations, service_quotes, quote_versions, quote_lines, job_assignments, job_milestones, job_evidence, customer_relationships, service_assets, maintenance_reminders, inventory_movements, expense_records, ledger_entries, payout_reconciliations, notification_devices, ai_action_audit. Reuse existing entities where equivalent; do not create duplicates. Every tenant-owned record carries tenant identifier, actor, timestamps and appropriate foreign keys; financial amounts use integer minor units or exact numeric with currency. Add indexes for tenant/status/time and geospatial queries as needed.

Migration: inventory schema and RPC signatures; backup and test restore; add nullable fields/new tables; backfill in batches; reconcile counts and balances; dual-read/write only if needed; enable flags for pilot; monitor; remove obsolete paths only after compatibility window. Rollback disables new flags and preserves newly created records; never reverse settled payments by deleting records.

## 9. Android implementation
Install compatible Capacitor plugins from editable parent project: push notifications, camera, geolocation, network, filesystem as needed; use vetted secure storage/biometric integration. Add permissions only for enabled features, request just in time, support denial. Configure Firebase/FCM and server token lifecycle, logout revocation, deep-link routing and notification channels. Use verified app links and allowlisted origins; validate external URLs. Background location only if essential, separately consented and compliant with store policy; foreground location preferred. Narrow FileProvider to specific export/cache subdirectories. Keep mixed content disabled and backup disabled unless a reviewed policy changes it. Verify Java 21, Gradle 8.14.3, AGP 8.13.0 and SDK 36 compatibility in CI. Evaluate R8/minification with regression tests. Regenerate Capacitor files using official sync workflow; do not patch generated files. Keep versionCode monotonic and signing identity intact.

Offline: cache minimum necessary job data with encryption where supported; queue drafts, evidence and messages with idempotency keys; show pending state and conflict resolution. Never mark payments or bookings confirmed offline. Clear tenant cache on logout/revocation. Test low-data mode, process death and reconnect.

## 10. Security and privacy
Enforce RLS on every exposed table and storage object, tenant membership and order participation; private provider contacts restricted. Audit SECURITY DEFINER functions, search_path, grants and input validation. No service-role keys in clients. Validate webhooks and rate-limit abuse; use MFA for privileged roles and payout changes. Implement audit logs, monitoring, incident response, backup/restore drills, retention and POPIA access/correction/deletion processes. Protect location and media; collect only necessary data. Obtain legal review of payment custody, insurance, tax invoices and regulated services. Review dependencies, secrets and WebView configuration; no sensitive tokens in logs. Verify signing credentials exposure and secure CI secret handling.

## 11. Implementation sequence and gates
| Phase | Indicative duration | Deliverables and exit gate |
|---|---|---|
| 0 | 1–2 weeks | obtain editable source/backend; baseline tests; secrets review; contract inventory; signed-off migration plan |
| 1 | 3–4 weeks | Today screen, navigation, inbox, push, reliability, accessibility; existing orders and payouts pass regression |
| 2 | 4–6 weeks | calendar capacity, quotes, service modes, dispatch, evidence; concurrency and field pilot tests pass |
| 3 | 4–6 weeks | CRM, staff, finance, inventory, storefront; ledger reconciliation and tenant tests pass |
| 4 | 4–6 weeks | AI brief, quote drafting, scan-to-service, reverse marketplace; approval and AI safety tests pass |
| 5 | ongoing | passport, recurring contracts, forecasting, AR and integrations; launch only after evidence of value |

Durations are planning estimates, not commitments; staffing, source access and dependencies determine schedule. Pilot proposed in Mbombela with beauty, home maintenance, automotive and digital providers. Start with limited cohort and manual support fallback.

## 12. QA and release acceptance
Unit tests for prices, state transitions and permissions; integration tests for RPCs, RLS, storage, webhooks, bookings and notifications; end-to-end tests for existing and new flows. Android instrumentation on API 24 and current supported devices, low-memory devices, permission denial, process death, offline and deep links. Test concurrent bookings, duplicate webhooks, partial refunds, expired quotes, revoked staff, malicious files and prompt injection. Accessibility and language tests. Release gates: no unresolved critical/high security defects; zero unexplained reconciliation variance; successful restore drill; all critical regression scenarios pass; staged rollout with crash monitoring and rollback flags. No production credentials in test fixtures.

## 13. Pilot KPIs (proposed targets, not measured baseline)
| KPI | Definition | Initial target |
|---|---|---|
| Activation | approved providers publishing first listing within 7 days | 70% |
| Response time | median time from inquiry to first provider response | under 15 minutes during availability |
| Booking conversion | confirmed bookings / eligible requests | establish baseline then +15% relative |
| Completion | completed / due confirmed jobs | 95% |
| Double bookings | conflicting confirmed reservations | zero |
| Financial reconciliation | unexplained ledger vs processor variance | zero |
| Crash-free sessions | sessions without crash | 99.5% |
| AI draft usefulness | accepted or edited useful drafts / rated drafts | 75% |
| Retention | active providers returning after 30 days | establish baseline then improve |

Instrument events with tenant-safe analytics and exclude test traffic. Review weekly by service mode; avoid incentivising unsafe speed or suppressing legitimate disputes.

## 14. Developer handoff checklist
- [ ] Obtain parent package.json, lockfile, provider frontend source, Capacitor source config, build scripts and redacted environment template.
- [ ] Obtain service-related Supabase migrations, RLS, RPC definitions, Edge Functions, payment webhook and storage policies; no production secrets or customer data.
- [ ] Confirm consumer and admin dependencies, actual payment partner capabilities and existing release pipeline.
- [ ] Establish baseline screenshots, test accounts, runtime logs and regression suite.
- [ ] Implement Phase 1 behind flags; review before schema or payment changes.
- [ ] Validate security, migration, release signing and pilot metrics before rollout.

## 15. Decisions and blockers
Proposed navigation, module names, pilot geography, targets and sequencing are design decisions, not user-approved commitments. The archive cannot establish runtime behaviour, full dependency versions, backend authorisation, actual payment settlement or current UI screenshots. No code has been changed, no app built, and no live service tested. Obtain the editable parent project before implementation. Prioritise reliability and business utility over costly AR or streaming experiments.
