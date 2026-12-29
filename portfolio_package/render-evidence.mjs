import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [outputDir, regressionTranscript] = process.argv.slice(2);
if (!outputDir || !regressionTranscript) {
  throw new Error('Usage: node portfolio_package/render-evidence.mjs <html-output-directory> <test-summary-file>');
}
await mkdir(outputDir, { recursive: true });

// Execute the unchanged demo in memory and expose its data for presentation only.
// Resolve its relative imports before loading the in-memory module.
const demoUrl = new URL('../src/demo.js', import.meta.url);
const demo = (await readFile(demoUrl, 'utf8')).replace(/from '(\.\/[^']+)'/g,
  (_, path) => 'from ' + JSON.stringify(new URL(path, demoUrl).href));
const moduleSource = demo + '\nexport { lab, output };';
const { lab, output } = await import('data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64'));

const escapeHtml = value => String(value ?? '—').replace(/[&<>"']/g,
  character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const table = (headers, rows) => '<table><thead><tr>' +
  headers.map(value => '<th>' + escapeHtml(value) + '</th>').join('') +
  '</tr></thead><tbody>' + rows.map(row => '<tr>' +
    row.map(value => '<td>' + escapeHtml(value) + '</td>').join('') +
    '</tr>').join('') + '</tbody></table>';

async function writeView(name, title, subtitle, content, label = 'LOCAL SYNTHETIC DEMO') {
  const page = '<!doctype html><html lang="en"><meta charset="utf-8"><title>' + escapeHtml(title) +
    '</title><style>' +
    'body{margin:0;background:#eef3f7;color:#142b3a;font:22px "Segoe UI",sans-serif}' +
    'main{padding:52px 64px}h1{font-size:52px;margin:10px 0 8px}p{margin:0 0 24px;color:#345569}' +
    '.label{font-weight:700;letter-spacing:.12em;color:#075c55;font-size:18px}' +
    'table{width:100%;border-collapse:collapse;background:white;border:1px solid #c7d8e1}' +
    'th,td{padding:9px 16px;text-align:left;border-bottom:1px solid #dde6ec;white-space:nowrap}' +
    'th{background:#143a4b;color:white}tr:nth-child(even){background:#f6fafb}' +
    'pre{background:#142b3a;color:#effaff;padding:26px;line-height:1.5;font:26px Consolas,monospace}' +
    '.columns{display:grid;grid-template-columns:1fr 1.3fr;gap:20px}</style>' +
    '<main><div class="label">' + escapeHtml(label) + '</div><h1>' + escapeHtml(title) +
    '</h1><p>' + escapeHtml(subtitle) + '</p>' + content + '</main></html>';
  await writeFile(join(outputDir, name + '.html'), page);
}

const requests = [...lab.requests.values()];
const audit = output.audit;
const result = output.demonstration;
const summary = result.reconciliation_summary;

await writeView('02_transaction_requests', 'Transaction requests', 'Final request states from the local demo model',
  table(['Source event', 'Transaction type', 'Status', 'USD cents'],
    requests.map(row => [row.source_event_id, row.transaction_type, row.request_status, row.amount_minor])));

await writeView('03_approval_workflow', 'Approval and payload evidence',
  'Selected audit events and the recorded review of the synthetic refund',
  table(['Event', 'Actor', 'Outcome', 'Detail'], audit.filter(row =>
    ['DIRECT_APPROVAL', 'APPROVAL', 'IDEMPOTENCY_CONFLICT', 'DUPLICATE_ATTEMPT'].includes(row.event_type))
    .slice(0, 8).map(row => [row.event_type, row.actor, row.outcome, row.evidence_summary || row.error_code])));

const transactionTypes = new Map([...lab.ledger.values()].map(row => [row.transaction_id, row.transaction_type]));
await writeView('04_double_entry_ledger', 'Double-entry posting lines',
  'Five committed transactions and ten posting lines from the local demo model',
  table(['Transaction type', 'Account', 'Debit cents', 'Credit cents'],
    [...lab.postings.values()].map(row =>
      [transactionTypes.get(row.transaction_id), row.account_id, row.debit_minor, row.credit_minor])));

await writeView('05_reconciliation', 'Reconciliation ' + summary.status, 'Committed local demo totals in USD cents',
  table(['Measure', 'Value'], [['Scope', summary.accounting_period], ['Expected minor units', summary.expected_amount_minor],
    ['Actual minor units', summary.actual_amount_minor], ['Difference', summary.difference_minor], ['Findings', summary.findings.length]]));

const failure = audit.find(row => row.event_type === 'PROCESSING_FAILURE');
await writeView('06_recovery_and_balances', 'Interrupted recovery and balances',
  'Composite of the injected local failure, recovery result and signed account balances',
  '<div class="columns">' + table(['Recovery evidence', 'Value'], [
    ['Injected event', failure?.error_code], ['Recovery status', result.recovery.status],
    ['Duplicate', result.recovery.duplicate], ['Committed transactions', result.ledger_count]
  ]) + table(['Account', 'Signed cents'], Object.entries(result.final_accounts)) + '</div>');

const transcript = (await readFile(regressionTranscript, 'utf8')).split(/\r?\n/)
  .filter(line => /^ℹ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) \d+(?:\.\d+)?$/.test(line.trim()));
if (!transcript.some(line => line.trim() === 'ℹ tests 90') || !transcript.some(line => line.trim() === 'ℹ pass 90') ||
    !transcript.some(line => line.trim() === 'ℹ fail 0') || !transcript.some(line => line.trim() === 'ℹ skipped 0')) {
  throw new Error('Expected a genuine npm test summary with 90 passed, zero failed and zero skipped.');
}
await writeView('07_regression_tests', 'Automated regression results',
  'Extract from the current npm test terminal summary',
  '<pre>' + escapeHtml(transcript.join('\n')) + '</pre>', 'LOCAL REGRESSION TEST');
