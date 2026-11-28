# Tokenization implementation baseline

## Repository inventory

| Area | Existing implementation |
| --- | --- |
| UCoin | `public.ucoin_wallets` and `public.ucoin_transactions` are used by the universal purchase RPC and order redemption. Older migrations also define `public.ucoin_ledger`; compare its producers and coverage before deciding which historical records to import. |
| Transfers and cashouts | The repository includes transfer limits and usage, listings and bids, and cashout RPCs that refer to verified bank accounts. Review balances and open liabilities for each flow before selecting pilot eligibility or freezing writes. |
| Other wallets | `public.wallets` and `public.wallet_ledger` serve the fintech wallet. Earlier migrations define `public.platform_wallets`, `public.wallet_transactions`, and `public.bigold_wallets`. Establish each balance's units, owner, and write authority before reconciliation. |
| Checkout | Universal UCoin payments use a ten-cent reference and reserve a payment route on food orders, auctions, and service orders. The existing PayFast checkout and ITN handlers cover cash payment flows, including merchant payment requests. Review each order lifecycle and refund path before adding split payment. |
| Rewards | Existing UCoin award functions and the mining Edge Function need an event-by-event inventory before connecting reward claims to trusted producers. |

These findings come from repository source. Live configuration, data provenance, outstanding obligations, and provider terms require staging and production discovery.

## Ledger foundation

The migration creates the private `token_ledger` schema. UCoin starts disabled and the migration seeds no wallet accounts or balances. A trusted backend can call `post_token_ledger` when operation-specific rules are in place. The RPC posts one asset and two entries per transaction. Authenticated users can read their own projections through `get_token_ledger_balances`. Balance amounts are returned as decimal strings.

Use `token_ledger.projection_discrepancies` from a privileged database session to compare projected and recorded balances. A reconciled projection returns zero rows. This comparison covers the new ledger only. It does not determine whether a legacy balance or external payment was correct.

## Cutover and pilot dependencies

Record the authorized legacy sources, approved cutoff, export hash, and per-owner and per-asset reconciliation. Quarantine differences before opening entries. Grant production posting access through operation-specific workflows only after funding, token terms, and approvals are recorded. Rehearse reconciliation, cutover, and restore in staging.

## Checkout reservations

The service-only reservation RPC records the accepted quote and holds its units in one transaction. It uses the quote ID as its idempotency key. Each order can have one active hold or one successful capture. A released order can use a fresh quote. Capture and release are mutually exclusive, and expired holds can only be released. Quotes expire within 15 minutes of the initial reservation call.

The trusted checkout backend must verify order ownership, price and eligibility before submitting the quote, and confirm payment or cancellation before resolving a hold. Order identity is an order kind and UUID supplied by that backend. A scheduled expiry worker, PayFast integration, late-payment handling, and refunds remain separate work. The reservation migration stops if the earlier ledger already contains aggregate hold activity that needs reconciliation.

Versioned policies, lots, reward campaigns, provider payment state, settlements, other workers, and role-specific interfaces remain subsequent implementation work.
