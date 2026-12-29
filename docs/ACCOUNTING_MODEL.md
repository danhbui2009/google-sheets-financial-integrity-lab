# Accounting model

All amounts are integer USD cents. Debit-positive account balances are shown as debit minus credit. Liability, equity, and revenue account balances commonly appear negative under that convention. Customer subledger amounts are presented as positive obligations: receivable debit less available advance and credit liabilities.

| Event | Debit | Credit |
|---|---|---|
| OPENING_BALANCE | ACCOUNTS_RECEIVABLE | OPENING_BALANCE_EQUITY |
| INVOICE_CHARGE | ACCOUNTS_RECEIVABLE | SALES_REVENUE |
| PAYMENT_RECEIVED | CASH | ACCOUNTS_RECEIVABLE |
| ADVANCE_PAYMENT | CASH | CUSTOMER_ADVANCES |
| CUSTOMER_CREDIT | SALES_REVENUE | CUSTOMER_CREDITS |
| CREDIT_APPLICATION | CUSTOMER_CREDITS | ACCOUNTS_RECEIVABLE |
| REFUND | CUSTOMER_CREDITS | CASH |
| OPERATING_EXPENSE | OPERATING_EXPENSE | CASH |
| ADJUSTMENT | ACCOUNTS_RECEIVABLE | OPENING_BALANCE_EQUITY |
| REVERSAL | Reverse every original posting line | Reverse every original posting line |

Every event balances. A payment cannot exceed the customer's receivable. A credit application cannot exceed both receivable and credit. A refund cannot exceed available customer credit. A reversal has its own transaction and must target an unreversed committed transaction. This is an educational model, not a certified accounting or tax policy.

The parser accepts nonnegative decimal USD text with no more than two decimals and rejects unsupported precision instead of rounding. Financial calculations use safe integer minor units with overflow checks where totals are accumulated.
