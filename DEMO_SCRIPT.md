# 85-second demo walkthrough

The following is a recording script. No recording is included.

| Time | On screen | Narration |
|---|---|---|
| 0–10s | Local demo dashboard | “A finance spreadsheet needs to handle duplicate events and incomplete writes without distorting balances. This lab demonstrates that workflow using synthetic data.” |
| 10–25s | Redacted request and approval captures, if supplied. Otherwise, the approval diagram. | “Each event gets a stable key. The workflow binds the recorded review to the canonical request fields and verifies the payload before posting.” |
| 25–40s | Generated ledger CSV and demo duplicate result | “A committed transaction has balanced debit and credit entries. A repeated event returns the existing result. A changed request under the same key is rejected.” |
| 40–55s | Local recovery result and recovery diagram | “In the Owner-operated sandbox, a cancellation left an advance payment in processing. The resume runner checked the existing entries and recovered the transaction without duplicating its postings.” |
| 55–70s | Generated reconciliation result and redacted live balances if available | “The local demo reconciles at 20,550 cents per side. Separately, the synthetic Sheets sandbox reconciled at 5,350 cents per side and persisted seven checked account balances.” |
| 70–85s | Local test tally and scope slide or caption | “The local suite passes 90 checks. This is a single-Owner demonstration. First-time concurrent live posting and authenticated multi-user approvals remain outside the verified scope.” |

## Recording checklist

- Run the documented commands and refresh the local dashboard and CSV. Use the generated output on screen.
- Mark local output “Local synthetic demo.” Identify live images as “Owner-operated synthetic sandbox” only if actually captured.
- Use the workflow diagrams when an Owner image is unavailable. Review all frames against the [screenshot checklist](portfolio_package/SCREENSHOT_CHECKLIST.md).
- Preview footage for local paths, user details and URLs. Use readable zoom and remove notifications, bookmarks and tabs from the frame. Keep export and recording local until publication is authorized.
