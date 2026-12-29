import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

function sandbox({ timezone = 'Asia/Bangkok', dateCells = new Map() } = {}) {
  const sheets = new Map();
  let held = false;
  const logs = [];
  function insertSheet(name) {
    const rows = [];
    function range(row, column, height, width) {
      return {
        getValues: () => Array.from({ length: height }, (_, y) =>
          Array.from({ length: width }, (_, x) =>
            rows[row + y - 1]?.[column + x - 1] ?? '')),
        setValues(values) {
          values.forEach((cells, y) => cells.forEach((value, x) => {
            const target = rows[row + y - 1] ??= [];
            // Model numeric period text parsed in a general-format cell.
            const header = rows[0]?.[column + x - 1];
            target[column + x - 1] = ['period', 'accounting_period'].includes(header) &&
              /^\d{4}$/.test(value) ? Number(value) : value;
            if (header === 'effective_date' && dateCells.has(value)) {
              target[column + x - 1] = new Date(dateCells.get(value));
            }
          }));
        }
      };
    }
    const sheet = {
      getLastRow: () => rows.length,
      getRange: range,
      getDataRange: () => range(1, 1, rows.length, rows[0]?.length ?? 1),
      appendRow: values => range(rows.length + 1, 1, 1, values.length).setValues([values]),
      setFrozenRows() {}
    };
    sheets.set(name, sheet);
    return sheet;
  }
  const context = vm.createContext({
    Date,
    console: { log: value => logs.push(value) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getId: () => 'local-sandbox',
        getSpreadsheetTimeZone: () => timezone,
        getSheetByName: name => sheets.get(name),
        insertSheet
      }),
      flush() {}
    },
    LockService: { getScriptLock: () => ({
      tryLock() { if (held) return false; held = true; return true; },
      releaseLock() { held = false; }
    }) },
    Session: { getScriptTimeZone: () => 'Etc/UTC' },
    Utilities: {
      formatDate(date, timeZone, pattern) {
        assert.equal(pattern, 'yyyy-MM-dd');
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(date);
        const { year, month, day } = Object.fromEntries(parts.map(part => [part.type, part.value]));
        return year.padStart(4, '0') + '-' + month + '-' + day;
      },
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, value) => [...createHash(algorithm).update(value).digest()] }
  });
  for (const name of ['Schema', 'Workflow', 'SandboxVerification']) {
    vm.runInContext(readFileSync(new URL('../src/apps-script/' + name + '.gs', import.meta.url), 'utf8'), context);
  }
  context.initializeAuthorizedBlankWorkbook();
  assert.equal(context.validateWorkbookSchema().status, 'PASS');
  assert.throws(() => context.runSyntheticSandboxVerification(), /SANDBOX_MARKER_REQUIRED/);
  context.appendObject_('Config', { key: 'synthetic_sandbox_workbook_id', value: 'local-sandbox' });
  return { context, logs, setHeld: value => { held = value; } };
}

const opening = {
  source_system: 'synthetic-verification', source_event_id: 'event-0',
  transaction_type: 'OPENING_BALANCE', amount_minor: 1000, currency: 'USD',
  customer_id: 'SYNTHETIC-CUSTOMER', effective_date: '2026-12-20',
  accounting_period: '2026', requested_by: 'synthetic-requester'
};

function approvedOpening(context, payload = opening) {
  context.appendObject_('Accounting_Periods', { period: '2026', status: 'OPEN' });
  const { request_id: id } = context.createTransactionRequest(payload);
  assert.throws(() => context.processApprovedTransaction(id), /REQUEST_NOT_APPROVED/);
  assert.throws(() => context.approveTransactionRequest(id, 'APPROVE', payload.requested_by),
    /SEPARATION_OF_DUTIES_REQUIRED/);
  context.approveTransactionRequest(id, 'APPROVE', 'synthetic-reviewer', 'sandbox check');
  return id;
}

const bangkokDay = '2026-12-19T17:00:00.000Z';
const bangkokCells = new Map([[opening.effective_date, bangkokDay]]);

test('approved opening balance posts once through typed sheet ranges', () => {
  const { context, logs } = sandbox({ dateCells: bangkokCells });
  const id = approvedOpening(context);
  const [request] = context.table_('Transaction_Requests').rows;
  assert.equal(request.payload_hash, '5ab75c7e4bb842d555da028a18ba158ffb81db288ce80053236b736e4d6e3279');
  assert.equal(request.effective_date.toISOString(), bangkokDay);
  assert.equal(context.canonicalPayload_(request), context.canonicalPayload_(opening));
  const before = JSON.stringify(Object.keys(context.WORKSHEET_HEADERS).map(name => context.table_(name).rows));
  context.diagnoseSyntheticOpeningBalanceApproval();
  const diagnostic = JSON.parse(logs.at(-1));
  assert.equal(diagnostic.matchingApprovalCount, 1);
  assert.equal(diagnostic.requestStatus, 'APPROVED');
  assert.equal(diagnostic.requestTypes.effective_date, 'Date');
  assert.equal(Object.values(diagnostic.predicates).length, 5);
  assert.ok(Object.values(diagnostic.predicates).every(Boolean));
  assert.equal(JSON.stringify(Object.keys(context.WORKSHEET_HEADERS).map(name => context.table_(name).rows)), before);
  assert.equal(request.approval_required, false);
  assert.equal(request.amount_minor, 1000);
  assert.equal(request.accounting_period, 2026);
  assert.equal(request.original_transaction_id, '');
  for (const empty of ['', null, undefined]) {
    assert.equal(context.canonicalPayload_({ ...request, original_transaction_id: empty }),
      context.canonicalPayload_(request));
  }
  assert.equal(context.processApprovedTransaction(id).status, 'POSTED');
  assert.equal(context.createTransactionRequest(opening).request_id, id);
  assert.equal(context.processApprovedTransaction(id).duplicate, true);
  const postings = context.table_('Posting_Entries').rows;
  assert.equal(postings.length, 2);
  for (const row of [...postings, ...context.table_('Transaction_Ledger').rows]) {
    assert.equal(context.canonicalEffectiveDate_(row.effective_date), opening.effective_date);
  }
});

for (const [label, sheet, change, predicate] of [
  ['modified payload', 'Transaction_Requests', { amount_minor: 1001 }, 'recomputedHashMatches'],
  ['text amount', 'Transaction_Requests', { amount_minor: '1000' }, 'recomputedHashMatches'],
  ['changed calendar day', 'Transaction_Requests',
    { effective_date: new Date('2026-12-20T17:00:00.000Z') }, 'recomputedHashMatches'],
  ['missing approval', 'Approval_Queue', { request_id: 'other-request' }, 'approvalFound'],
  ['invalid approval hash', 'Approval_Queue', { payload_hash: 'invalid' }, 'approvalHashMatches'],
  ['invalid reviewer', 'Approval_Queue', { reviewer_id: 'other-reviewer' }, 'reviewerMatches']
]) {
  test(label + ' fails closed and is identified by read-only diagnostics', () => {
    const { context, logs } = sandbox();
    const id = approvedOpening(context);
    const [row] = context.table_(sheet).rows;
    context.updateObject_(sheet, row._row, { ...row, ...change });
    assert.throws(() => context.processApprovedTransaction(id), /APPROVAL_INVALID/);
    const auditBefore = context.table_('Audit_Log').rows.length;
    context.diagnoseSyntheticOpeningBalanceApproval();
    const result = JSON.parse(logs.at(-1));
    assert.equal(result.predicates[predicate], false);
    if (predicate !== 'approvalFound') {
      assert.deepEqual(Object.keys(result.predicates).filter(key => !result.predicates[key]), [predicate]);
    }
    assert.equal(context.table_('Audit_Log').rows.length, auditBefore);
    assert.equal(context.table_('Transaction_Requests').rows[0].processing_attempts, 0);
    assert.equal(context.table_('Transaction_Ledger').rows.length, 0);
    assert.equal(context.table_('Posting_Entries').rows.length, 0);
  });
}

test('sandbox harness recovers partial writes, balances all ten types and repeats rollover safely', () => {
  const { context, logs, setHeld } = sandbox({ dateCells: bangkokCells });
  context.runSyntheticSandboxVerification();
  const evidence = JSON.parse(logs.at(-1));
  assert.equal(evidence.reconciliation.expected_amount_minor, 5350);
  assert.equal(evidence.reconciliation.actual_amount_minor, 5350);
  assert.equal(evidence.reconciliation.difference_minor, 0);
  assert.equal(context.table_('Transaction_Ledger').rows.length, 10);
  assert.equal(context.table_('Posting_Entries').rows.length, 20);
  assert.equal(context.table_('Accounting_Periods').rows[0].status, 'CLOSED');
  assert.equal(context.table_('Accounting_Periods').rows[1].transition_id, evidence.transition.transition_id);
  setHeld(true);
  assert.throws(() => context.probeSyntheticSandboxLock(), /LOCK_TIMEOUT/);
  setHeld(false);
  context.probeSyntheticSandboxLock();
  assert.equal(logs.at(-1), 'Sandbox lock acquired by probe');
});

test('canonical dates and hashes use the spreadsheet calendar in either offset direction', () => {
  for (const [timezone, instant, day] of [
    ['Asia/Bangkok', bangkokDay, '2026-12-20'],
    ['America/Los_Angeles', '2027-01-01T02:00:00.000Z', '2026-12-31']
  ]) {
    const { context } = sandbox({ timezone });
    assert.equal(context.Session.getScriptTimeZone(), 'Etc/UTC');
    const fromDate = { ...opening, effective_date: new Date(instant) };
    const fromText = { ...opening, effective_date: day };
    const textPayload = context.canonicalPayload_(fromText);
    const datePayload = context.canonicalPayload_(fromDate);
    assert.equal(JSON.parse(datePayload).effective_date, day);
    assert.equal(datePayload, textPayload);
    assert.equal(context.hashText_(datePayload), context.hashText_(textPayload));
    assert.equal(context.createTransactionRequest(fromDate).effective_date, day);
    assert.equal(context.createTransactionRequest(fromText).effective_date, day);
  }
});

test('effective dates reject invalid dates and accept Gregorian leap days', () => {
  const { context } = sandbox();
  for (const value of [new Date(NaN), '2026-02-29', '1900-02-29', '2026-04-31',
    '2026-00-15', '2026-13-01', '2026-09-00', '0000-01-01', '2026-1-01',
    '12/20/2026', '2026-12-20T00:00:00Z', '2026-12-20\n', '', 46376, null, undefined]) {
    assert.throws(() => context.canonicalPayload_({ ...opening, effective_date: value }),
      /INVALID_EFFECTIVE_DATE/);
    assert.throws(() => context.createTransactionRequest({ ...opening, effective_date: value }),
      /INVALID_EFFECTIVE_DATE/);
  }
  assert.equal(context.table_('Transaction_Requests').rows.length, 0);
  assert.equal(context.canonicalEffectiveDate_('2000-02-29'), '2000-02-29');
  assert.equal(context.canonicalEffectiveDate_(new Date('2024-02-28T17:00:00Z')), '2024-02-29');
});

function snapshot(context, names) {
  return JSON.stringify(names.map(name => context.table_(name).rows));
}

const fixtureTables = ['Transaction_Requests', 'Approval_Queue', 'Transaction_Ledger', 'Posting_Entries'];
const resumeTables = [...fixtureTables, 'Accounting_Periods', 'Reconciliation', 'Audit_Log'];

function finishResume(context, logs, remaining) {
  for (let index = 0; index < remaining; index++) {
    context.resumeSyntheticSandboxVerification();
    const checkpoint = JSON.parse(logs.at(-1));
    assert.equal(checkpoint.status, 'FIXTURE_POSTED');
    assert.equal(checkpoint.completedFixtures, 10 - remaining + index + 1);
  }
  context.resumeSyntheticSandboxVerification();
  const result = JSON.parse(logs.at(-1));
  assert.equal(result.status, 'RESUME_COMPLETE');
  assert.equal(result.completedFixtures, 10);
  assert.equal(result.ledgerRows, 10);
  assert.equal(result.postingRows, 20);
  assert.equal(result.committedDebitMinor, 5350);
  assert.equal(result.committedCreditMinor, 5350);
  assert.equal(result.differenceMinor, 0);
  assert.equal(context.table_('Accounting_Periods').rows[0].status, 'CLOSED');
  assert.equal(context.table_('Accounting_Periods').rows[1].transition_id, result.transitionId);
  return result;
}

test('resume continues after four transactions written by the fresh harness and preserves every prior row', () => {
  const { context, logs } = sandbox({ dateCells: bangkokCells });
  for (const event of ['REQUEST_CREATED', 'PROCESSING_FAILURE', 'APPROVAL', 'PROCESSING_FAILURE']) {
    context.logAudit_(event, { evidence_summary: 'preserved historical run' });
  }
  const create = context.createTransactionRequest;
  context.createTransactionRequest = payload => {
    if (payload.source_event_id === 'event-4') throw new Error('STOP_AFTER_FOUR');
    return create(payload);
  };
  assert.throws(() => context.runSyntheticSandboxVerification(), /STOP_AFTER_FOUR/);
  context.createTransactionRequest = create;
  assert.throws(() => context.runSyntheticSandboxVerification(), /FRESH_SANDBOX_REQUIRED/);
  const existing = resumeTables.map(name => JSON.stringify(context.table_(name).rows));
  const before = snapshot(context, resumeTables);
  context.preflightSyntheticSandboxResume();
  assert.equal(snapshot(context, resumeTables), before);
  const preflight = JSON.parse(logs.at(-1));
  assert.equal(preflight.status, 'RESUME_PREFLIGHT_PASS');
  assert.equal(preflight.completedFixtures, 4);
  assert.equal(preflight.postingRows, 8);
  assert.equal(preflight.nextFixture, 'event-4');
  finishResume(context, logs, 6);
  for (const name of [...fixtureTables, 'Audit_Log']) {
    const original = existing[resumeTables.indexOf(name)];
    assert.equal(JSON.stringify(context.table_(name).rows.slice(0, JSON.parse(original).length)), original);
  }
  const after = snapshot(context, resumeTables);
  const transitionId = JSON.parse(logs.at(-1)).transitionId;
  finishResume(context, logs, 0);
  assert.equal(JSON.parse(logs.at(-1)).transitionId, transitionId);
  assert.equal(snapshot(context, resumeTables), after);
});

for (const boundary of ['period seed', 'pending approval', 'approved', 'processing before ledger',
  'ledger before postings', 'partial posting', 'two postings before commit',
  'committed before request sync', 'posted']) {
  test('resume recovers after ' + boundary, () => {
    const { context, logs } = sandbox({ dateCells: bangkokCells });
    context.appendObject_('Accounting_Periods', { period: '2026', status: 'OPEN' });
    let id;
    if (boundary !== 'period seed') {
      context.appendObject_('Accounting_Periods', { period: '2027', status: 'OPEN' });
      id = context.createTransactionRequest(opening).request_id;
      if (boundary !== 'pending approval') {
        context.approveTransactionRequest(id, 'APPROVE', 'synthetic-reviewer', 'sandbox check');
      }
    }
    const append = context.appendObject_;
    const update = context.updateObject_;
    const stop = () => { throw new Error('INTERRUPTED'); };
    if (boundary === 'processing before ledger') {
      context.appendObject_ = (name, value) => name === 'Transaction_Ledger' ? stop() : append(name, value);
    } else if (boundary === 'ledger before postings') {
      context.appendObject_ = (name, value) => name === 'Posting_Entries' ? stop() : append(name, value);
    } else if (boundary === 'committed before request sync') {
      context.updateObject_ = (name, row, value) =>
        name === 'Transaction_Requests' && value.request_status === 'POSTED' ? stop() : update(name, row, value);
    }
    if (boundary === 'partial posting' || boundary === 'two postings before commit') {
      let writes = 0;
      const limit = boundary === 'partial posting' ? 1 : 2;
      assert.throws(() => context.processApprovedTransaction_(id, () => {
        if (++writes === limit) stop();
      }), /INTERRUPTED/);
      assert.equal(context.table_('Posting_Entries').rows.length, limit);
    } else if (['processing before ledger', 'ledger before postings', 'committed before request sync'].includes(boundary)) {
      assert.throws(() => context.processApprovedTransaction(id), /INTERRUPTED/);
    } else if (boundary === 'posted') {
      context.processApprovedTransaction(id);
    }
    context.appendObject_ = append;
    context.updateObject_ = update;
    if (boundary === 'ledger before postings') {
      // A cancelled execution may skip the catch block and leave PROCESSING.
      const [request] = context.table_('Transaction_Requests').rows;
      update('Transaction_Requests', request._row, { ...request, request_status: 'PROCESSING' });
    }
    const priorPosts = JSON.stringify(context.table_('Posting_Entries').rows);
    const priorLedger = context.table_('Transaction_Ledger').rows[0];
    finishResume(context, logs, boundary === 'posted' ? 9 : 10);
    assert.equal(JSON.stringify(context.table_('Posting_Entries').rows.slice(0, JSON.parse(priorPosts).length)), priorPosts);
    if (priorLedger?.posting_status === 'COMMITTED') {
      assert.equal(JSON.stringify(context.table_('Transaction_Ledger').rows[0]), JSON.stringify(priorLedger));
    }
  });
}

for (const [label, sheet, change, append] of [
  ['unexpected synthetic payload', 'Transaction_Requests', { amount_minor: 1001 }],
  ['unexpected stored hash', 'Transaction_Requests', { payload_hash: 'other' }],
  ['unrelated request', 'Transaction_Requests', { request_id: 'unrelated' }, true],
  ['missing approval', 'Approval_Queue', { request_id: '' }],
  ['inconsistent approval', 'Approval_Queue', { reviewer_id: 'other' }],
  ['pending approval with existing decision', 'Transaction_Requests', { request_status: 'PENDING_APPROVAL' }],
  ['duplicate posting', 'Posting_Entries', {}, true],
  ['changed posting amount', 'Posting_Entries', { debit_minor: 9 }],
  ['changed ledger hash', 'Transaction_Ledger', { payload_hash: 'other' }],
  ['unexpected accounting period', 'Accounting_Periods', { period: 2028 }, true]
]) {
  test('resume rejects ' + label + ' without a workbook write', () => {
    const { context } = sandbox();
    context.resumeSyntheticSandboxVerification();
    const [row] = context.table_(sheet).rows;
    if (append) context.appendObject_(sheet, { ...row, ...change });
    else context.updateObject_(sheet, row._row, { ...row, ...change });
    const before = snapshot(context, resumeTables);
    assert.throws(() => context.preflightSyntheticSandboxResume(), /SANDBOX_RESUME_UNSAFE/);
    assert.throws(() => context.resumeSyntheticSandboxVerification(), /SANDBOX_RESUME_UNSAFE/);
    assert.equal(snapshot(context, resumeTables), before);
  });
}

test('resume finishes a rollover interrupted after source close without changing its timestamp', () => {
  const { context, logs } = sandbox();
  for (let i = 0; i < 10; i++) context.resumeSyntheticSandboxVerification();
  const [source] = context.table_('Accounting_Periods').rows;
  const closedAt = '2026-12-29T03:00:00.000Z';
  context.updateObject_('Accounting_Periods', source._row,
    { ...source, status: 'CLOSED', closed_at: closedAt });
  finishResume(context, logs, 0);
  assert.equal(context.table_('Accounting_Periods').rows[0].closed_at, closedAt);
});

test('resume honors sandbox identity and the shared writer lock', () => {
  const { context, setHeld } = sandbox();
  setHeld(true);
  assert.throws(() => context.resumeSyntheticSandboxVerification(), /LOCK_TIMEOUT/);
  setHeld(false);
  assert.equal(context.table_('Transaction_Requests').rows.length, 0);
  const [marker] = context.table_('Config').rows;
  context.updateObject_('Config', marker._row, { ...marker, value: 'different-workbook' });
  assert.throws(() => context.resumeSyntheticSandboxVerification(), /SANDBOX_MARKER_REQUIRED/);
  assert.equal(context.table_('Accounting_Periods').rows.length, 0);
});

test('resume verifies an already completed fresh harness without appending evidence or reposting', () => {
  const { context, logs } = sandbox({ dateCells: bangkokCells });
  context.runSyntheticSandboxVerification();
  const before = snapshot(context, resumeTables);
  const transitionId = JSON.parse(logs.at(-1)).transition.transition_id;
  finishResume(context, logs, 0);
  assert.equal(JSON.parse(logs.at(-1)).transitionId, transitionId);
  assert.equal(snapshot(context, resumeTables), before);
});

test('resume rejects an approved request whose approval row never landed', () => {
  const { context } = sandbox();
  const append = context.appendObject_;
  context.appendObject_ = (name, row) => {
    if (name !== 'Approval_Queue') append(name, row);
  };
  approvedOpening(context);
  context.appendObject_ = append;
  context.appendObject_('Accounting_Periods', { period: '2027', status: 'OPEN' });
  const before = snapshot(context, resumeTables);
  assert.throws(() => context.resumeSyntheticSandboxVerification(), /SANDBOX_RESUME_UNSAFE:event-0:approval/);
  assert.equal(snapshot(context, resumeTables), before);
});

const sourceTables = [...fixtureTables, 'Accounting_Periods'];
const finalizationTables = [...resumeTables, 'Account_Balances', 'Dashboard'];

function completedSandbox() {
  const fixture = sandbox({ dateCells: bangkokCells });
  const { context, logs } = fixture;
  for (let index = 0; index < 10; index++) context.resumeSyntheticSandboxVerification();
  finishResume(context, logs, 0);
  return fixture;
}

test('finalization verifies the ten-fixture checkpoint, persists scoped reports and repeats without writes', () => {
  const { context, logs } = completedSandbox();
  const source = snapshot(context, sourceTables);
  const before = snapshot(context, finalizationTables);
  const audit = JSON.stringify(context.table_('Audit_Log').rows);
  context.preflightSyntheticSandboxFinalization();
  const preflight = JSON.parse(logs.at(-1));
  assert.equal(preflight.status, 'FINALIZATION_PREFLIGHT_PASS');
  assert.equal(preflight.transitionId, 'PER_bde16788948b1591a071ded8');
  assert.equal(preflight.reconciliationRows, 0);
  assert.equal(preflight.balanceRows, 0);
  assert.equal(snapshot(context, finalizationTables), before);

  context.finalizeSyntheticSandboxVerification();
  const result = JSON.parse(logs.at(-1));
  assert.equal(result.status, 'FINALIZATION_COMPLETE');
  assert.equal(result.sourceDigest, preflight.sourceDigest);
  assert.equal(result.closedAt, preflight.closedAt);
  assert.equal(result.reconciliationStatus, 'PASS');
  assert.equal(result.committedDebitMinor, 5350);
  assert.equal(result.committedCreditMinor, 5350);
  assert.equal(result.differenceMinor, 0);
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.addedAuditEvents, ['SANDBOX_FINALIZATION_COMPLETED']);
  assert.deepEqual(result.accountBalances, {
    ACCOUNTS_RECEIVABLE: 2400, CASH: 1150, CUSTOMER_ADVANCES: -800, CUSTOMER_CREDITS: -200,
    OPENING_BALANCE_EQUITY: -1000, OPERATING_EXPENSE: 50, SALES_REVENUE: -1600
  });
  assert.equal(Object.values(result.accountBalances).reduce((sum, value) => sum + value, 0), 0);
  assert.equal(snapshot(context, sourceTables), source);
  const rows = context.table_('Reconciliation').rows;
  assert.equal(rows.length, 1);
  assert.equal(String(rows[0].accounting_period), '2026');
  assert.equal(rows[0].reconciliation_run_id, result.reconciliationRunId);
  assert.equal(rows[0].actual_amount_minor, 5350);
  assert.equal(rows[0].findings_json, '[]');
  const balances = context.table_('Account_Balances').rows;
  assert.equal(balances.length, 7);
  for (const row of balances) {
    assert.equal(String(row.as_of_period), '2026');
    assert.equal(row.balance_minor, result.accountBalances[row.account_id]);
    assert.equal(row.rebuilt_at, rows[0].execution_timestamp);
  }
  assert.equal(context.table_('Dashboard').rows[0].metric_value, 10);
  assert.equal(JSON.stringify(context.table_('Audit_Log').rows.slice(0, -1)), audit);
  const persisted = snapshot(context, finalizationTables);

  context.finalizeSyntheticSandboxVerification();
  assert.equal(JSON.parse(logs.at(-1)).status, 'FINALIZATION_ALREADY_COMPLETE');
  context.preflightSyntheticSandboxFinalization();
  assert.equal(JSON.parse(logs.at(-1)).complete, true);
  context.replaySyntheticCommittedPosting();
  assert.equal(JSON.parse(logs.at(-1)).status, 'COMMITTED_REPLAY_VERIFIED');
  finishResume(context, logs, 0);
  assert.equal(snapshot(context, finalizationTables), persisted);
});

for (const [sheet, threshold] of [
  ['Reconciliation', 1], ['Account_Balances', 3], ['Dashboard', 1], ['Audit_Log', 1]
]) {
  test('finalization recovers after interruption writing ' + sheet, () => {
    const { context, logs } = completedSandbox();
    const before = snapshot(context, sourceTables);
    const auditCount = context.table_('Audit_Log').rows.length;
    const append = context.appendObject_;
    let writes = 0;
    context.appendObject_ = (name, row) => {
      append(name, row);
      if (name === sheet && ++writes === threshold) throw new Error('INTERRUPTED_FINALIZATION');
    };
    assert.throws(() => context.finalizeSyntheticSandboxVerification(), /INTERRUPTED_FINALIZATION/);
    context.appendObject_ = append;
    const [firstRun] = context.table_('Reconciliation').rows;
    context.preflightSyntheticSandboxFinalization();
    context.finalizeSyntheticSandboxVerification();
    assert.match(JSON.parse(logs.at(-1)).status, /^FINALIZATION_(ALREADY_)?COMPLETE$/);
    assert.equal(snapshot(context, sourceTables), before);
    assert.equal(context.table_('Audit_Log').rows.length, auditCount + 1);
    assert.equal(context.table_('Account_Balances').rows.length, 7);
    assert.equal(context.table_('Dashboard').rows.length, 1);
    assert.equal(context.table_('Reconciliation').rows.length, 1);
    assert.equal(context.table_('Reconciliation').rows[0].execution_timestamp, firstRun.execution_timestamp);
  });
}

for (const [label, mutate] of [
  ['missing posting', context => {
    const read = context.table_;
    context.table_ = name => {
      const table = read(name);
      return name === 'Posting_Entries' ? { ...table, rows: table.rows.slice(1) } : table;
    };
  }],
  ['duplicate posting', context => context.appendObject_('Posting_Entries', context.table_('Posting_Entries').rows[0])],
  ['incorrect account mapping', context => updateFirst(context, 'Posting_Entries', { account_id: 'CASH' })],
  ['incorrect posting amount', context => updateFirst(context, 'Posting_Entries', { debit_minor: 999 })],
  ['incorrect currency', context => updateFirst(context, 'Posting_Entries', { currency: 'EUR' })],
  ['incorrect period', context => updateFirst(context, 'Posting_Entries', { accounting_period: '2027' })],
  ['orphan posting', context => updateFirst(context, 'Posting_Entries', { transaction_id: 'missing' })],
  ['invalid approval', context => updateFirst(context, 'Approval_Queue', { decision: 'REJECT' })],
  ['invalid ledger reference', context => updateFirst(context, 'Transaction_Ledger', { correlation_id: 'missing' })],
  ['incorrect checkpoint', context => updateFirst(context, 'Accounting_Periods', { status: 'OPEN' })],
  ['unexpected request', context => context.appendObject_('Transaction_Requests', { request_id: 'unrelated' })],
  ['unexpected derived row', context => context.appendObject_('Account_Balances', { account_id: 'CASH' })]
]) {
  test('finalization rejects ' + label + ' before writing', () => {
    const { context, logs } = completedSandbox();
    mutate(context);
    const before = snapshot(context, finalizationTables);
    assert.throws(() => context.preflightSyntheticSandboxFinalization(), /SANDBOX_(RESUME|FINALIZATION)_UNSAFE/);
    assert.throws(() => context.finalizeSyntheticSandboxVerification(), /SANDBOX_(RESUME|FINALIZATION)_UNSAFE/);
    const result = JSON.parse(logs.at(-1));
    assert.equal(result.status, 'FINALIZATION_BLOCKED');
    assert.equal(result.findings.length, 1);
    assert.equal(snapshot(context, finalizationTables), before);
  });
}

function updateFirst(context, sheet, change) {
  const [row] = context.table_(sheet).rows;
  context.updateObject_(sheet, row._row, { ...row, ...change });
}

test('Apps Script competing first-time posting times out during a partial write and retries without duplicates', () => {
  const { context } = sandbox();
  const id = approvedOpening(context);
  assert.equal(context.createTransactionRequest(opening).request_id, id);
  assert.throws(() => context.createTransactionRequest({ ...opening, amount_minor: 1001 }), /IDEMPOTENCY_CONFLICT/);
  let attempted = false;
  assert.throws(() => context.processApprovedTransaction_(id, () => {
    if (attempted) return;
    attempted = true;
    assert.throws(() => context.processApprovedTransaction(id), /LOCK_TIMEOUT/);
    assert.equal(context.table_('Posting_Entries').rows.length, 1);
    assert.equal(context.table_('Transaction_Ledger').rows[0].posting_status, 'PROCESSING');
    assert.equal(context.runReconciliation(undefined, false).expected_amount_minor, 0);
    throw new Error('INTERRUPTED_RACE');
  }), /INTERRUPTED_RACE/);
  assert.equal(context.processApprovedTransaction(id).duplicate, false);
  assert.equal(context.processApprovedTransaction(id).duplicate, true);
  assert.equal(context.table_('Transaction_Requests').rows.length, 1);
  assert.equal(context.table_('Transaction_Ledger').rows.length, 1);
  assert.equal(context.table_('Posting_Entries').rows.length, 2);
  assert.equal(context.runReconciliation(undefined, false).difference_minor, 0);
});

test('Apps Script invalid decision and changed protected payload fail without posting', () => {
  const { context } = sandbox();
  context.appendObject_('Accounting_Periods', { period: '2026', status: 'OPEN' });
  const request = context.createTransactionRequest({ ...opening, transaction_type: 'ADJUSTMENT' });
  assert.equal(request.approval_required, true);
  assert.throws(() => context.approveTransactionRequest(request.request_id, 'UNKNOWN', 'synthetic-reviewer'),
    /INVALID_DECISION/);
  assert.equal(context.table_('Approval_Queue').rows.length, 0);
  context.approveTransactionRequest(request.request_id, 'APPROVE', 'synthetic-reviewer');
  updateFirst(context, 'Transaction_Requests', { customer_id: 'OTHER-SYNTHETIC' });
  assert.throws(() => context.processApprovedTransaction(request.request_id), /APPROVAL_INVALID/);
  assert.equal(context.table_('Transaction_Ledger').rows.length, 0);
  assert.equal(context.table_('Posting_Entries').rows.length, 0);
});

test('Apps Script rejects first posting to a closed period without affecting accepted ledger rows', () => {
  const { context } = completedSandbox();
  const before = snapshot(context, ['Transaction_Ledger', 'Posting_Entries', 'Accounting_Periods']);
  const request = context.createTransactionRequest({ ...opening, source_event_id: 'closed-period-probe' });
  context.approveTransactionRequest(request.request_id, 'APPROVE', 'synthetic-reviewer');
  assert.throws(() => context.processApprovedTransaction(request.request_id), /PERIOD_NOT_OPEN/);
  assert.equal(snapshot(context, ['Transaction_Ledger', 'Posting_Entries', 'Accounting_Periods']), before);
});

test('Apps Script competing creation serializes the same key before request persistence', () => {
  const { context } = sandbox();
  const append = context.appendObject_;
  let competed = false;
  context.appendObject_ = (name, row) => {
    if (name === 'Transaction_Requests' && !competed) {
      competed = true;
      assert.throws(() => context.createTransactionRequest(opening), /LOCK_TIMEOUT/);
      assert.equal(context.table_('Transaction_Requests').rows.length, 0);
    }
    append(name, row);
  };
  const first = context.createTransactionRequest(opening);
  assert.equal(competed, true);
  assert.equal(context.createTransactionRequest(opening).request_id, first.request_id);
  assert.throws(() => context.createTransactionRequest({ ...opening, amount_minor: 1001 }), /IDEMPOTENCY_CONFLICT/);
  assert.equal(context.table_('Transaction_Requests').rows.length, 1);
  assert.equal(context.table_('Transaction_Ledger').rows.length, 0);
  assert.equal(context.table_('Posting_Entries').rows.length, 0);
});

test('Apps Script serializes competing independent requests and preserves both posting sets after retry', () => {
  const { context } = sandbox();
  const first = approvedOpening(context);
  const second = context.createTransactionRequest({
    ...opening, source_event_id: 'independent-1', transaction_type: 'INVOICE_CHARGE', amount_minor: 250
  }).request_id;
  context.approveTransactionRequest(second, 'APPROVE', 'synthetic-reviewer');
  let competed = false;
  const firstResult = context.processApprovedTransaction_(first, () => {
    if (competed) return;
    competed = true;
    assert.throws(() => context.processApprovedTransaction(second), /LOCK_TIMEOUT/);
    assert.equal(context.table_('Posting_Entries').rows.length, 1);
    assert.equal(context.table_('Transaction_Ledger').rows[0].posting_status, 'PROCESSING');
    assert.equal(context.runReconciliation(undefined, false).expected_amount_minor, 0);
  });
  assert.equal(competed, true);
  const secondResult = context.processApprovedTransaction(second);
  assert.equal(secondResult.duplicate, false);
  assert.equal(context.processApprovedTransaction(first).duplicate, true);
  assert.equal(context.processApprovedTransaction(second).duplicate, true);
  const ledger = context.table_('Transaction_Ledger').rows;
  const postings = context.table_('Posting_Entries').rows;
  assert.equal(ledger.length, 2);
  assert.equal(new Set(ledger.map(row => row.transaction_id)).size, 2);
  assert.equal(postings.length, 4);
  assert.equal(new Set(postings.map(row => row.posting_id)).size, 4);
  for (const id of [firstResult.transaction_id, secondResult.transaction_id]) {
    assert.equal(ledger.find(row => row.transaction_id === id).posting_status, 'COMMITTED');
    assert.equal(postings.filter(row => row.transaction_id === id).length, 2);
  }
  const reconciled = context.runReconciliation(undefined, false);
  assert.equal(reconciled.status, 'PASS');
  assert.equal(reconciled.expected_amount_minor, 1250);
  assert.equal(reconciled.actual_amount_minor, 1250);
  assert.equal(reconciled.difference_minor, 0);
  assert.equal(context.deriveCommittedBalances_().ACCOUNTS_RECEIVABLE, 1250);
});

test('Apps Script rejects posting an approved request to an unknown period without financial writes', () => {
  const { context } = sandbox();
  const requestId = approvedOpening(context, { ...opening, accounting_period: '2099' });
  const before = snapshot(context, ['Transaction_Requests', 'Approval_Queue', 'Transaction_Ledger', 'Posting_Entries']);
  assert.throws(() => context.processApprovedTransaction(requestId), /PERIOD_NOT_OPEN/);
  assert.equal(snapshot(context, ['Transaction_Requests', 'Approval_Queue', 'Transaction_Ledger', 'Posting_Entries']), before);
});
