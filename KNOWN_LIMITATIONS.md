# Known limitations

- The local store is in memory. The fault adapter simulates durable write stages but does not reproduce Sheets persistence guarantees or platform failures.
- Google Sheets has no general multi-step database transaction. The Apps Script script lock serializes calls through that project only; it does not control manual edits, other projects, external writers, or uncontrolled paths.
- The private Owner-operated synthetic sandbox verified reconciliation and balance finalization. First-time live concurrent posting, exact lock overlap timing and complete live negative approval write tests remain unverified. Quota characterization is deferred.
- Local actor names and reviewer roles are synthetic labels. They do not authenticate Google identities. A real deployment needs owner-approved identity mapping, least-privilege access, independent reviewer authorization, and restricted workbook/script permissions.
- Spreadsheet audit rows are append-oriented, not immutable, tamper-proof, or independently authenticated. Privileged editors can change them.
- The annual transition is an operational rollover that snapshots cumulative ledger balances. It does not post statutory closing entries or perform tax, financial statement, or GAAP/IFRS compliance work.
- The business rules are deliberately small. Refunds consume customer credit liability; credit applications consume available customer credit and receivable. Complex allocation, write-offs, taxes, bank settlement, and external accounting integrations are out of scope.
- No multi-currency, real-time dashboard, database isolation, or unconditional exactly-once guarantee is provided.

Consider a transactional database when multiple independent writers, high write volume, strict isolation, external integrations, formal audit requirements, or regulated financial reporting are needed.

V1.0 was accepted with these limitations for a private single-Owner synthetic demonstration. Multi-user authorization and production financial use are outside the approved scope. Monetary rules are limited to USD. Statutory accounting and tax reporting are outside scope.
