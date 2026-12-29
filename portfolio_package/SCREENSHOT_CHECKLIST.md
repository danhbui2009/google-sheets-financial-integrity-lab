# Visual evidence and capture instructions

All seven PNGs are 1440 × 810. The first is a browser capture of the generated dashboard. The next five are presentation-only browser views of actual synthetic model data and audit output. The last shows the summary lines captured from the current `npm test` output. No live workbook captures are included.

| Image | Classification | Actual source |
|---|---|---|
| [01 Project overview](screenshots/01_project_overview.png) | LOCAL SYNTHETIC DEMO | Generated HTML dashboard |
| [02 Transaction requests](screenshots/02_transaction_requests.png) | LOCAL SYNTHETIC DEMO | Request rows from the running demo model |
| [03 Approval workflow](screenshots/03_approval_workflow.png) | LOCAL SYNTHETIC DEMO | Synthetic refund approval, direct-approval policy and duplicate audit events |
| [04 Double-entry ledger](screenshots/04_double_entry_ledger.png) | LOCAL SYNTHETIC DEMO | All ten posting lines from five committed demo transactions |
| [05 Reconciliation](screenshots/05_reconciliation.png) | LOCAL SYNTHETIC DEMO | Computed 20,550 cents per side and zero difference |
| [06 Recovery and balances](screenshots/06_recovery_and_balances.png) | LOCAL SYNTHETIC DEMO | Composite of the injected interruption, recovery result and seven signed balances |
| [07 Regression tests](screenshots/07_regression_tests.png) | LOCAL REGRESSION TEST | Actual 90-test terminal summary |

[Four Mermaid diagrams](../docs/ARCHITECTURE.md) document the architecture and workflows separately. They are architecture diagrams, not captures of live application screens.

## Reproduce locally

Run `npm test` and retain the terminal summary in a UTF-8 text file. Run `npm run demo` and capture the generated dashboard in a local browser. From the project root run `node portfolio_package/render-evidence.mjs <output-directory> <test-summary-file>`. This presentation-only script executes the unchanged demo in memory and renders local HTML evidence pages. Capture each page at 1440 × 810 using a clean browser session. No external images, fonts, browser components or libraries are included in the archive.

Check visible synthetic IDs, values and evidence labels. Remove browser chrome, URLs, account details, local paths and image metadata before sharing. If live visuals are ever authorized, capture only the existing accepted checkpoint and label it LIVE SANDBOX CAPTURE. Do not rerun financial writes to obtain visuals.
