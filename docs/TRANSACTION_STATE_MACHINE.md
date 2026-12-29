# Transaction request state machine

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> PENDING_APPROVAL
  DRAFT --> APPROVED: explicit synthetic direct approval policy
  DRAFT --> CANCELLED
  PENDING_APPROVAL --> APPROVED
  PENDING_APPROVAL --> REJECTED
  PENDING_APPROVAL --> CANCELLED
  APPROVED --> PROCESSING
  APPROVED --> CANCELLED
  PROCESSING --> POSTED
  PROCESSING --> FAILED_RETRYABLE
  PROCESSING --> FAILED_REVIEW_REQUIRED
  FAILED_RETRYABLE --> PROCESSING
  FAILED_RETRYABLE --> POSTED: committed record recovery
  FAILED_RETRYABLE --> FAILED_REVIEW_REQUIRED
```

Rejected and cancelled requests never post. A posted transaction is immutable; corrections use a new adjustment or reversal. Approval binds request ID, payload hash, decision, synthetic reviewer, timestamp, and reason. Payload changes clear prior approval and return the request to pending review. Default local behavior sends even non-threshold requests to review; direct approval exists only when explicitly enabled in the synthetic policy.
