# Architecture and workflow diagrams

The Node demo uses a local ledger model. The bound Apps Script implementation operates directly on Google Sheets. Both are exercised by the local regression suite, with spreadsheet and lock mocks for the Apps Script tests.

## System architecture

```mermaid
flowchart LR
  Owner[Owner] --> GAS[Bound Apps Script]
  subgraph Sheets[Google Sheets tabs]
    Req[Transaction Requests]
    App[Approval Queue]
    Ledger[Transaction Ledger]
    Posts[Posting Entries]
    Period[Accounting Periods]
    Reports[Reconciliation and Account Balances]
    Audit[Audit Log]
  end
  GAS --> Req
  GAS --> App
  GAS --> Guard[Canonical payload hash and idempotency checks]
  Guard --> Lock[Script Lock serializes participating writers]
  Lock --> Ledger
  Lock --> Posts
  GAS --> Period
  GAS --> Reports
  GAS --> Audit
  Node[Node local demo] --> Artifacts[Local JSON, CSV and HTML]
```

## Financial transaction lifecycle

```mermaid
flowchart TD
  Input[Source event] --> Check[Validate and hash canonical payload]
  Check --> Key{Idempotency key exists?}
  Key -- Same hash --> Existing[Return original request]
  Key -- Different hash --> Conflict[Reject conflicting event]
  Key -- New --> Pending[Pending approval]
  Pending --> Decision{Synthetic reviewer decision}
  Decision -- Reject --> End[Rejected]
  Decision -- Approve --> Lock[Acquire Script Lock for posting]
  Lock --> Guards[Verify approval hash, payload and open period]
  Guards --> Ledger[Write or resume processing ledger]
  Ledger --> Entries[Write or verify deterministic entries]
  Entries --> Commit[Validate pair and commit ledger]
  Commit --> Posted[Mark request POSTED and record audit]
```

## Interrupted posting recovery

```mermaid
flowchart TD
  Start[Interrupted transaction] --> Inspect[Inspect request, approval, ledger and posting IDs]
  Inspect --> Safe{Existing rows coherent?}
  Safe -- No --> Stop[Stop for review and preserve evidence]
  Safe -- Yes --> Commit{Ledger committed?}
  Commit -- Yes --> Sync[Verify complete entry pair and sync request if needed]
  Commit -- No --> Retry[Retry approved request under Script Lock]
  Retry --> Validate[Verify existing entries and write only missing entries]
  Validate --> Finish[Commit ledger and mark request POSTED]
  Sync --> Checkpoint[Verified checkpoint]
  Finish --> Checkpoint
```

## Reconciliation and balance finalization

```mermaid
flowchart TD
  Check[Verify fixtures, approvals, periods and unique posting pairs] --> Committed[Use committed ledger and posting entries]
  Committed --> Recon[Reconcile counts, amounts and balance]
  Committed --> Balances[Compute signed account balances]
  Period[Existing rollover ID and closed period] --> Check
  Recon --> Persist[Write or verify scoped reconciliation row]
  Balances --> Report[Write or verify balances and count metric]
  Persist --> Audit[Read back reports before finalization audit event]
  Report --> Audit
  Audit --> Repeat[Verified repeat adds no rows]
```
