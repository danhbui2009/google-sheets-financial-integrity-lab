# Quick start

Install Node.js 20 or later with npm. From the project directory, run:

```powershell
npm test
npm run demo
npm run doctor
```

No dependency installation or Google account is required. If you want to validate the lockfile first, run `npm ci --offline --no-audit --no-fund`. Expect 90 tests, demo reconciliation at 20,550 cents per side and a passing doctor check.

After the demo, open `portfolio_package/demo-dashboard.html` in a local browser. Review `artifacts/demo-results.json` and `artifacts/demo-ledger.csv`. To verify deterministic output on your machine:

```powershell
$paths = @('artifacts/demo-results.json', 'artifacts/demo-ledger.csv', 'portfolio_package/demo-dashboard.html')
$before = Get-FileHash -LiteralPath $paths -Algorithm SHA256
npm run demo
$after = Get-FileHash -LiteralPath $paths -Algorithm SHA256
Compare-Object $before.Hash $after.Hash -SyncWindow 0
```

An empty comparison means the hashes of all three outputs matched. Optional `npm run fixtures` regenerates the checked-in seed-41 datasets. The commands run the local model and test mocks. Live sandbox setup and deployment are separate operations.
