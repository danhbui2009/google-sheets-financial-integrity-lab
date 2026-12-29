# Building a Reliable Financial Workflow on Google Sheets

## Business context and risk

Small operations teams often use Sheets to coordinate invoices, receipts and refunds. A repeat event can post twice, an interrupted write can leave one side of an entry, and a modified request can differ from what was approved. The lab makes these cases visible and recoverable with fictional transactions.

## Design

A stable source event key identifies the request. A canonical payload hash binds the review decision to the financial fields. Under a shared script lock, the posting path writes or validates deterministic ledger and posting rows and admits a transaction to committed balances only after its entries balance. Reconciliation and account balances are computed from committed postings. The operational rollover checks readiness and preserves the prior-period history. See the [workflow diagrams](docs/ARCHITECTURE.md).

## Engineering history

- **FIX-001 · Date round-trip.** Sheets returned a JavaScript Date for an effective date that had been hashed as text. The recomputed approval hash failed. Formatting the calendar date in the spreadsheet timezone restored the intended representation while preserving comparisons against the stored approved hash.
- **FIX-002 · Interrupted execution.** A live run was cancelled after 93.464 seconds for an unknown reason. The advance payment was left in PROCESSING with both postings present. The resume runner verified those rows, committed the transaction and left the posting count at eight during that recovery. It then completed the remaining fixtures.
- **FIX-003 · Financial finalization.** The finalizer persisted a scoped PASS reconciliation, seven account balances and a Dashboard metric. A repeated finalization preserved report timestamps and appended no audit event.
- **FIX-004 · Targeted assurance.** Local coverage increased to 90 tests by exercising competing creation, independent posting and unknown-period rejection in the Apps Script mock. The accepted Apps Script implementation required no additional changes.

## Verification and outcome

The local model and Apps Script mocks exercise approval, duplicate events, interrupted commits, reconciliation, rollover and concurrency schedules. The dependency-free demo reconciles at 20,550 cents per side. Independently observed synthetic Sheets evidence shows 10 committed transactions, 20 unique posting entries and 5,350 cents per side. Seven persisted balances match an independent calculation from those lines. Owner-supplied execution output reported stable source and audit digests and 59 audit events before and after the final read-only preflight.

The business value is a reviewable way to answer whether an event was already posted, whether the reviewed payload changed, and whether an interruption left work to recover. First-time financial contention is unverified live. Reviewer labels are synthetic, audit cells are editable by privileged users, and production identity and access controls require separate work. This was an independent demonstration using fictional values.
