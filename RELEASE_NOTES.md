# v1.0.0 — Financial Integrity Lab

Initial demonstration release candidate for the private, single-Owner synthetic workflow accepted on December 29, 2026.

- Ten supported USD-cent event types, from opening balances, invoices and payments through credits, refunds, adjustments and reversals.
- Canonical payload validation, synthetic approval decisions and deterministic event keys, ledger IDs and posting IDs.
- Interrupted execution recovery, reconciliation, persisted account balances and an operational period rollover that preserves committed financial history.
- Reproducible Node demo, 90 passing regression tests with no failures or skips, four Mermaid diagrams and seven labeled local evidence captures.

The local demo reconciles at 20,550 cents per side. Separately, the accepted synthetic sandbox contains ten committed transactions, twenty unique postings and one persisted PASS reconciliation at 5,350 cents per side, with seven independently verified balances. Owner-supplied read-only execution logs report stable source and audit digests.

First-time live financial posting concurrency, exact overlap timing and complete live negative approval testing remain unverified. Synthetic reviewer labels do not provide authenticated authorization. Privileged spreadsheet editors can change financial or audit cells outside the script lock. Quota characterization, multi-currency and statutory reporting are outside the demonstrated scope.

Owner-controlled materials are licensed under the [MIT License](LICENSE).
