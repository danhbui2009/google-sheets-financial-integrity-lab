# Google Sheets Financial Integrity Lab

**Reliable spreadsheet-based financial workflows with double-entry posting, approval checks, idempotency, reconciliation and interrupted execution recovery.**

Google Sheets makes transaction tracking accessible to small businesses and operations teams. Duplicate submissions, interrupted writes and unclear approval history can make a spreadsheet difficult to reconcile. This independent synthetic demonstration shows how to handle those cases with a request queue, deterministic posting IDs and inspectable recovery evidence.

**V1.0 · Owner-operated demo release candidate · Development closed.** The demonstrated scope is a private, single-Owner workflow using fictional records.

## How it works

The local Node.js engine provides a reproducible demo and synthetic fixtures. The bound Google Apps Script implementation reads and writes the corresponding Sheets tabs. The test suite exercises both the local model and Apps Script source with typed Sheets and lock mocks. See the [four architecture and workflow diagrams](docs/ARCHITECTURE.md).

A source event creates a request with a stable idempotency key and canonical payload hash. The workflow records a synthetic review decision and checks it against the stored request before a first posting. Under the script lock it creates a processing ledger row, writes or validates the deterministic entries, checks balancing and commits the ledger before marking the request posted. Committed entries feed reconciliation, balances and the operational rollover. The [transaction state model](docs/TRANSACTION_STATE_MACHINE.md) describes recovery paths.

## Supported transactions

Opening balance, invoice charge, payment received, advance payment, customer credit, credit application, refund, operating expense, adjustment and reversal. All amounts use integer USD cents. The [accounting model](docs/ACCOUNTING_MODEL.md) explains the posting rules.

## Quick start

Use Node.js 20 or newer and npm. There are no third-party npm dependencies.

```powershell
npm test
npm run demo
npm run doctor
```

Open `portfolio_package/demo-dashboard.html` after running the demo. Inspect `artifacts/demo-results.json` for reconciliation and recovery and `artifacts/demo-ledger.csv` for posting lines. These outputs are generated locally. See the [quick start](QUICK_START.md) for a deterministic repeat check.

## Google Apps Script integration

The source defines a 12-tab schema and a V8 manifest scoped to the current spreadsheet. Apps Script functions handle request intake, review, posting, recovery, synthetic verification and report finalization. A live setup requires separately authorized Owner operation of a restricted synthetic workbook. The local quick start needs no Google sign-in or deployment.

## Demo screenshots

![Local synthetic dashboard with five committed transactions, ten posting entries and a passing reconciliation](portfolio_package/screenshots/01_project_overview.png)

These images come from the local Node demo or the local regression suite. The live sandbox results below are recorded separately.

| Evidence | Preview |
|---|---|
| Requests and approval | [Transaction requests](portfolio_package/screenshots/02_transaction_requests.png) · [Approval and payload evidence](portfolio_package/screenshots/03_approval_workflow.png) |
| Posting and reconciliation | [Double-entry posting lines](portfolio_package/screenshots/04_double_entry_ledger.png) · [Reconciliation PASS](portfolio_package/screenshots/05_reconciliation.png) |
| Recovery and testing | [Interrupted recovery and account balances](portfolio_package/screenshots/06_recovery_and_balances.png) · [Automated regression results](portfolio_package/screenshots/07_regression_tests.png) |


## Verification and live case study

| Evidence | Result |
|---|---|
| Current local regression suite | 90 passed, zero failed, zero skipped |
| Local demo | Reconciliation PASS, 20,550 cents per side, zero difference |
| Independently observed synthetic sandbox | 10 committed transactions, 20 unique postings, 5,350 cents per side, zero difference |
| Persisted sandbox outputs | One PASS reconciliation, seven independently checked account balances, one Dashboard metric, 59 audit events |
| Owner-operated read-only preflight | Complete with no findings and no new audit events. Owner-supplied logs reported unchanged source and audit digests. |

A live Sheets date round-trip caused an approval hash mismatch. The repair canonicalized the calendar date in the spreadsheet timezone. A later cancelled execution left postings for a transaction in PROCESSING. The resume runner verified and recovered that transaction without duplicating its postings. Read the [technical case study](CASE_STUDY.md).

## Security and limitations

Synthetic reviewer labels represent application data. Google account identity and spreadsheet editing privileges are separate. Script Lock coordinates participating script writers. Privileged editors can change workbook cells, including audit rows. First-time concurrent live posting, exact lock overlap timing and complete live negative approval testing remain unverified. Multi-user role-based authorization, tamper-resistant audit storage, quota characterization, multi-currency, statutory accounting and tax reporting are outside the demonstration scope. See [known limitations](KNOWN_LIMITATIONS.md).

## Repository structure

| Path | Purpose |
|---|---|
| `src/core/` | Local ledger model and posting rules |
| `src/apps-script/` | Bound Apps Script workflow, sandbox verification and manifest |
| `fixtures/` | Deterministic synthetic data |
| `test/` | Financial, recovery and integration regressions |
| `docs/` | Architecture, schema and financial workflow reference |
| `portfolio_package/` | Local evidence screenshots, presentation renderer and generated dashboard after the demo |

## License

Owner-controlled project materials are licensed under the [MIT License](LICENSE). Copyright (c) 2026 Bui Huu Danh.
