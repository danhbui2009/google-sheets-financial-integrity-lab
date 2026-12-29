# V1.0 verification report

**OWNER_OPERATED_DEMO_RELEASE_CANDIDATE · DEVELOPMENT CLOSED**

| Evidence | Result | Provenance |
|---|---|---|
| Current local regression suite | 90 passed, zero failed or skipped | Node.js v24.16.0, npm 11.13.0. Apps Script source exercised with typed Sheets and Script Lock mocks. |
| Local demo | PASS, 20,550 cents per side, zero difference | Local synthetic data and in-memory model. |
| Deterministic demo | JSON, CSV and HTML SHA-256 matched across two runs | Current local byte comparison across each of the three generated files. |
| Doctor | PASS | Current local preflight, existing V8 manifest and 12-sheet schema. |
| Accepted live checkpoint | 10 POSTED requests, 10 approvals, 10 committed transactions, 20 unique entries, debit and credit 5,350 cents each, zero difference | Independently observed synthetic Sheets counts and financial totals. |
| Persisted live outputs | PASS reconciliation, seven independently verified balance rows, one Dashboard metric, two accounting periods, 59 audit events | Independently observed synthetic Sheets records. |
| Final read-only preflight | Complete, no findings, 59 audit rows before and after, zero added events, original run and transition unchanged | Owner-supplied Apps Script execution output reported unchanged hashes. They were not independently recomputed. |
| Access and security checklist | Owner confirmed completion | Owner confirmation. Packaging involved no live platform inspection. |

First-time concurrent financial posting, exact overlap during successful lock contention and full live negative approval write testing remain unverified. See [known limitations](KNOWN_LIMITATIONS.md).
## FIX-004 historical verification

Baseline 87/87 and final 90/90 tests passed, zero skipped. Demo passed at 20,550 cents per side with zero difference. Doctor passed. Three new tests cover lock contention before request persistence, competing independent postings, and unknown period rejection through the Apps Script path. No Apps Script source changes or local-agent live execution. Live Owner execution and mocked tests are separate evidence classes.

## FIX-003 historical local evidence

- Before editing: 67/67 tests passed. Demo and doctor passed.
- After editing: 87/87 tests passed. Demo reconciled at 20,550 cents each side with zero difference. Doctor passed with the existing V8 manifest and 12-sheet schema.
- New tests exercise strict deterministic checkpoint validation, scoped reconciliation and balance persistence, interrupted report writes, idempotency, data corruption, competing posting attempts in the mock, and the closed-period posting restriction.
- The private evidence register preserves the independently observed checkpoint and Owner-supplied recovery and lock evidence. This local run did not access the sandbox.


## Historical initial-run evidence

| Check | Result | Evidence |
|---|---|---|
| Dependency install | HISTORICAL PASS | `npm install`; 0 dependencies, 0 reported vulnerabilities |
| Local tests | HISTORICAL PASS | `npm test`; 33 tests passed, 0 failed |
| Demo | HISTORICAL PASS | `npm run demo`; created 5 committed transactions, 10 posting rows, duplicate unchanged, recovered transaction, reconciliation PASS |
| Clean fixture | HISTORICAL PASS | `npm run fixtures`; seed 41, 20 customers, 200 requests, 3 duplicate submissions, 1 conflict, 5 fault stages |
| Doctor | HISTORICAL PASS | `npm run doctor`; 12 schema sheets, 10 transaction types, 9 request states, Apps Script V8 manifest found |
| Apps Script syntax | HISTORICAL PASS | Apps Script source parsed as JavaScript using Node `vm.Script`; required entrypoint names found |
| Demo determinism | HISTORICAL PASS | Two sequential runs produced identical SHA-256 `6C06E8C6801C95E0131446914ED231A30DF3033BB2BF1D9D66949E130B55C49D` |
| Secret/network source scan | HISTORICAL PASS | No credential signatures, live fetch/request calls, or prohibited project name found in the new project source/artifacts |
| Existing projects changed | HISTORICAL PASS | New project created in its own directory. Existing candidate sources were read-only and no code was copied. |
| Git status | NOT APPLICABLE | The new project directory is not inside a Git worktree; no Git status is available here. |

## Observable demo results

- A repeated invoice event returned the existing result; ledger count, posting count, and balances were unchanged.
- An injected interruption after one posting row recovered to one committed transaction and one two-entry posting set.
- Clean demo reconciliation returned `PASS` with no findings: debits 20,550 cents, credits 20,550 cents, difference 0.
- The annual preview was ready and transition execution created a deterministic opening snapshot without new ledger entries.
- The golden dataset independently specifies USD 185.00 debits and USD 185.00 credits, with expected customer receivables and advances.

## Assumptions and boundaries

Tests and demo use `LOCAL_MOCK`, synthetic actors, and synthetic records. The lock model simulates deterministic single-writer contention. Fault injection tests local durable-stage recovery behavior. The original report checked syntax and entrypoint names. Current tests also execute Apps Script functions in Node against typed mock sheets and deterministic lock contention.

The original run left the following **NOT VERIFIED**: actual Google Apps Script runtime behavior; real `LockService` concurrency; Google Sheets quotas and execution limits; live permissions and authentication; real Google API integration; live workbook compatibility; and production operational resilience. No live workbook, OAuth, deployment, client system, paid service, or external integration was used.

At the time of the initial run no project license was assigned. The v1.0.0 candidate now includes the Owner-authorized [MIT License](LICENSE). P2/P3 scope such as multi-currency, statutory close, production identity, database migration, advanced reports, and external integrations remains deferred.
