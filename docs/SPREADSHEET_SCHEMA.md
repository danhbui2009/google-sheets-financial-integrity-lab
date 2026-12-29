# Spreadsheet schema

All worksheets use the exact ordered headers exported by `SCHEMAS` in `src/core/engine.js` and `WORKSHEET_HEADERS` in `src/apps-script/Schema.gs`. Keys are stable IDs, never row numbers. IDs are text. Dates are ISO `YYYY-MM-DD`; periods are explicit strings (`2026`, `2027`); amounts are safe integer USD cents. The Apps Script initializer creates missing worksheets and writes headers only into empty sheets; it rejects nonempty header mismatches and does not clear data.

| Sheet | Purpose and key relationships |
|---|---|
| Config | Configuration key/value descriptions |
| Accounts | `account_id`, account name/type/normal balance |
| Customers | `customer_id`, synthetic display label, status |
| Transaction_Requests | `request_id`; unique `idempotency_key`; customer and period references; request state |
| Approval_Queue | request ID, bound payload hash, decision, reviewer, timestamp, reason |
| Transaction_Ledger | `transaction_id`; event key, type, customer, period, commit status and original transaction |
| Posting_Entries | `posting_id`; transaction and account references; debit/credit minor units |
| Account_Balances | derived snapshot by account and period |
| Reconciliation | run ID, scope, result, minor-unit totals, serialized findings |
| Accounting_Periods | explicit period status and transition ID |
| Audit_Log | event ID, correlation, request/transaction, actor label, outcome and evidence summary |
| Dashboard | metric ID/value timestamp |

Required columns are the full listed header row for that sheet. Customer IDs are required for customer-facing receivable, advance, credit, refund, opening balance, and adjustment events. Currency must be USD. Transaction states and transaction types are enumerated by the local engine.
