function sandboxGuard_() {
  var workbook = SpreadsheetApp.getActiveSpreadsheet();
  var marker = table_('Config').rows.find(function(row) {
    return row.key === 'synthetic_sandbox_workbook_id';
  });
  if (!marker || marker.value !== workbook.getId()) throw new Error('SANDBOX_MARKER_REQUIRED');
}

function syntheticFixturePayload_(index, reversalTarget) {
  var type = VALID_TRANSACTION_TYPES[index];
  var payload = {
    source_system: 'synthetic-verification', source_event_id: 'event-' + index,
    transaction_type: type, amount_minor: [1000,2000,500,800,400,100,100,50,200,200][index],
    currency: 'USD', customer_id: 'SYNTHETIC-CUSTOMER', effective_date: '2026-12-20',
    accounting_period: '2026', requested_by: 'synthetic-requester'
  };
  if (type === 'REVERSAL') payload.original_transaction_id = reversalTarget;
  return payload;
}

function runSyntheticSandboxVerification() {
  sandboxGuard_();
  ['Transaction_Requests','Transaction_Ledger','Posting_Entries','Approval_Queue','Accounting_Periods'].forEach(function(name) {
    if (table_(name).rows.length) throw new Error('FRESH_SANDBOX_REQUIRED:' + name);
  });
  function expect(condition, label) {
    if (!condition) throw new Error('SANDBOX_ASSERTION:' + label);
  }
  function rejects(action, code) {
    try { action(); } catch (error) { if (error.message === code) return; throw error; }
    throw new Error('EXPECTED_REJECTION:' + code);
  }
  ['2026','2027'].forEach(function(period) {
    appendObject_('Accounting_Periods', {period:period, status:'OPEN'});
  });
  var original;
  VALID_TRANSACTION_TYPES.forEach(function(type, i) {
    var input = syntheticFixturePayload_(i, original);
    var request = createTransactionRequest(input);
    var id = request.request_id;
    rejects(function(){processApprovedTransaction(id);}, 'REQUEST_NOT_APPROVED');
    rejects(function(){approveTransactionRequest(id,'APPROVE','synthetic-requester');}, 'SEPARATION_OF_DUTIES_REQUIRED');
    approveTransactionRequest(id,'APPROVE','synthetic-reviewer','sandbox check');
    if (i === 0) {
      rejects(function(){
        processApprovedTransaction_(id, function(){throw new Error('SYNTHETIC_INTERRUPTION');});
      }, 'SYNTHETIC_INTERRUPTION');
      expect(table_('Posting_Entries').rows.length === 1, 'partial write persisted');
      expect(runRecoveryInspection().some(function(row){return row.request_id===id;}), 'recovery inspection');
    }
    var result = processApprovedTransaction(id);
    if (type === 'ADJUSTMENT') original = result.transaction_id;
    expect(createTransactionRequest(input).request_id === id, 'duplicate submission');
    expect(processApprovedTransaction(id).transaction_id === result.transaction_id, 'duplicate processing');
    input.amount_minor++;
    rejects(function(){createTransactionRequest(input);}, 'IDEMPOTENCY_CONFLICT');
  });
  var reconciliation = runReconciliation();
  expect(reconciliation.status === 'PASS' && reconciliation.expected_amount_minor === 5350 &&
    reconciliation.actual_amount_minor === 5350 && reconciliation.difference_minor === 0, 'reconciliation totals');
  expect(table_('Transaction_Ledger').rows.length === 10 &&
    table_('Posting_Entries').rows.length === 20, 'row counts');
  var preview = previewAnnualTransition('2026','2027');
  expect(preview.ready && preview.opening_balances.ACCOUNTS_RECEIVABLE === 2400 &&
    preview.opening_balances.CUSTOMER_ADVANCES === -800 &&
    preview.opening_balances.CUSTOMER_CREDITS === -200, 'opening balances');
  var transition = executeApprovedAnnualTransition('2026','2027','synthetic-reviewer');
  expect(executeApprovedAnnualTransition('2026','2027','synthetic-reviewer').transition_id === transition.transition_id,
    'repeat rollover');
  var events = table_('Audit_Log').rows.map(function(row){return row.event_type;});
  ['APPROVAL','DUPLICATE_ATTEMPT','IDEMPOTENCY_CONFLICT','PROCESSING_FAILURE','POSTING_COMPLETED',
   'RECONCILIATION_COMPLETED','PERIOD_TRANSITION'].forEach(function(event){
    expect(events.indexOf(event)>=0, 'audit event ' + event);
  });
  console.log(JSON.stringify({reconciliation:reconciliation, transition:transition, auditRows:events.length}));
}

function holdSyntheticSandboxLock() {
  sandboxGuard_();
  withWriterLock_(function(){
    console.log('Sandbox lock acquired');
    Utilities.sleep(15000);
  });
}

function probeSyntheticSandboxLock() {
  sandboxGuard_();
  withWriterLock_(function(){console.log('Sandbox lock acquired by probe');});
}

function diagnoseSyntheticOpeningBalanceApproval() {
  sandboxGuard_();
  var requestId = deterministicId_('REQ', 'synthetic-verification:event-0');
  var requests = table_('Transaction_Requests').rows.filter(function(row) {
    return row.request_id === requestId;
  });
  if (requests.length !== 1) throw new Error('EXPECTED_ONE_SYNTHETIC_OPENING_REQUEST');
  var request = requests[0];
  var approvals = table_('Approval_Queue').rows.filter(function(row) {
    return row.request_id === requestId;
  });
  var approval = approvals[approvals.length - 1];
  function types(row, fields) {
    var result = {};
    fields.forEach(function(field) {
      var value = row ? row[field] : undefined;
      result[field] = value instanceof Date ? 'Date' :
        value === '' ? 'empty string' : value === null ? 'null' : typeof value;
    });
    return result;
  }
  var recomputedHash = hashText_(canonicalPayload_(request));
  console.log(JSON.stringify({
    matchingApprovalCount: approvals.length,
    requestStatus: request.request_status,
    requestTypes: types(request, ['request_id', 'request_status', 'transaction_type', 'customer_id',
      'amount_minor', 'currency', 'effective_date', 'accounting_period', 'original_transaction_id',
      'approval_required', 'requested_by', 'approved_by', 'approved_at', 'payload_hash']),
    approvalTypes: types(approval, ['request_id', 'decision', 'reviewer_id', 'decision_timestamp',
      'payload_hash']),
    predicates: {
      approvalFound: !!approval,
      approvedDecision: !!approval && approval.decision === 'APPROVE',
      reviewerMatches: !!approval && approval.reviewer_id === request.approved_by,
      approvalHashMatches: !!approval && approval.payload_hash === request.payload_hash,
      recomputedHashMatches: recomputedHash === request.payload_hash
    }
  }));
}

function requireSyntheticResume_(condition, detail) {
  if (!condition) throw new Error('SANDBOX_RESUME_UNSAFE:' + detail);
}

function syntheticResumeRows_(sheet, key, allowed) {
  var rows = new Map();
  table_(sheet).rows.forEach(function(row) {
    var id = row[key];
    requireSyntheticResume_(allowed.has(id) && !rows.has(id), sheet + ':unexpected_or_duplicate_row');
    rows.set(id, row);
  });
  return rows;
}

function syntheticResumeFixtures_() {
  var adjustment = VALID_TRANSACTION_TYPES.indexOf('ADJUSTMENT');
  var reversalTarget = deterministicId_('TX', 'synthetic-verification:event-' + adjustment);
  return VALID_TRANSACTION_TYPES.map(function(type, index) {
    var payload = syntheticFixturePayload_(index, reversalTarget);
    var key = payload.source_system + ':' + payload.source_event_id;
    return {
      payload: payload, key: key, hash: hashText_(canonicalPayload_(payload)),
      requestId: deterministicId_('REQ', key), transactionId: deterministicId_('TX', key)
    };
  });
}

function verifySyntheticResumeFixture_(fixture, request, approval, ledger, posts) {
  var input = fixture.payload;
  if (!request) {
    requireSyntheticResume_(!approval && !ledger && !posts.length, input.source_event_id + ':orphan_rows');
    return false;
  }
  var label = input.source_event_id;
  var status = request.request_status;
  var pending = status === 'PENDING_APPROVAL';
  var posted = status === 'POSTED';
  var retry = status === 'PROCESSING' || status === 'FAILED_RETRYABLE';
  requireSyntheticResume_(request.idempotency_key === fixture.key &&
    request.source_system === input.source_system && request.source_event_id === input.source_event_id &&
    request.requested_by === input.requested_by && request.currency === input.currency &&
    request.payload_hash === fixture.hash &&
    hashText_(canonicalPayload_(request)) === fixture.hash, label + ':request_payload');
  requireSyntheticResume_(pending || posted || retry || status === 'APPROVED', label + ':request_state');
  requireSyntheticResume_(posted ? request.posted_transaction_id === fixture.transactionId :
    request.posted_transaction_id === '', label + ':posted_link');
  if (pending) {
    requireSyntheticResume_(!approval && request.approved_by === '' && request.approved_at === '',
      label + ':inconsistent_pending_approval');
  } else {
    requireSyntheticResume_(approval && approval.decision === 'APPROVE' &&
      approval.reviewer_id === 'synthetic-reviewer' && approval.reviewer_id === request.approved_by &&
      approval.payload_hash === fixture.hash && approval.reason === 'sandbox check' &&
      approval.decision_timestamp && request.approved_at,
      label + ':approval');
  }
  if (!ledger) {
    requireSyntheticResume_(!posted && !posts.length, label + ':missing_ledger');
    return false;
  }

  var committed = ledger.posting_status === 'COMMITTED';
  requireSyntheticResume_((posted && committed) ||
    (retry && (committed || ledger.posting_status === 'PROCESSING')), label + ':ledger_state');
  requireSyntheticResume_(ledger.idempotency_key === fixture.key &&
    ledger.source_event_id === input.source_event_id && ledger.correlation_id === fixture.requestId &&
    ledger.currency === input.currency && ledger.payload_hash === fixture.hash && hashText_(canonicalPayload_(ledger)) === fixture.hash &&
    ledger.posting_entry_count === 2 && (committed ? !!ledger.committed_at : ledger.committed_at === ''),
    label + ':ledger_payload');

  var expected = postingRules_(input, fixture.transactionId);
  var expectedById = new Map(expected.map(function(post) { return [post.posting_id, post]; }));
  requireSyntheticResume_(expected.length === 2 && expectedById.size === 2 &&
    (committed ? posts.length === 2 : posts.length <= 2), label + ':posting_count');
  posts.forEach(function(post) {
    var match = expectedById.get(post.posting_id);
    requireSyntheticResume_(match && post.account_id === match.account_id &&
      post.customer_id === match.customer_id && post.currency === match.currency &&
      post.debit_minor === match.debit_minor && post.credit_minor === match.credit_minor &&
      canonicalEffectiveDate_(post.effective_date) === input.effective_date &&
      String(post.accounting_period) === input.accounting_period, label + ':posting_payload');
  });
  return posted;
}

function inspectSyntheticResume_() {
  sandboxGuard_();
  requireSyntheticResume_(validateWorkbookSchema().status === 'PASS', 'schema');
  var fixtures = syntheticResumeFixtures_();
  var requestIds = new Set(fixtures.map(function(fixture) { return fixture.requestId; }));
  var txIds = new Set(fixtures.map(function(fixture) { return fixture.transactionId; }));
  var requests = syntheticResumeRows_('Transaction_Requests', 'request_id', requestIds);
  var approvals = syntheticResumeRows_('Approval_Queue', 'request_id', requestIds);
  var ledger = syntheticResumeRows_('Transaction_Ledger', 'transaction_id', txIds);
  var postingIds = new Set();
  var postsByTransaction = new Map();
  var postings = table_('Posting_Entries').rows;
  postings.forEach(function(post) {
    requireSyntheticResume_(txIds.has(post.transaction_id) && !postingIds.has(post.posting_id),
      'Posting_Entries:unexpected_or_duplicate_row');
    postingIds.add(post.posting_id);
    var group = postsByTransaction.get(post.transaction_id) || [];
    group.push(post);
    postsByTransaction.set(post.transaction_id, group);
  });

  var next = null;
  var completed = 0;
  fixtures.forEach(function(fixture) {
    var request = requests.get(fixture.requestId);
    var tx = ledger.get(fixture.transactionId);
    var approval = approvals.get(fixture.requestId);
    var posts = postsByTransaction.get(fixture.transactionId) || [];
    requireSyntheticResume_(!next || (!request && !approval && !tx && !posts.length),
      fixture.payload.source_event_id + ':non_sequential_fixture');
    if (verifySyntheticResumeFixture_(fixture, request, approval, tx, posts)) {
      completed++;
    } else if (!next) {
      next = { fixture: fixture, request: request };
    }
  });

  var reconciliation = runReconciliation(undefined, false);
  requireSyntheticResume_(reconciliation.status === 'PASS' && reconciliation.difference_minor === 0,
    'reconciliation');
  if (!next) {
    requireSyntheticResume_(ledger.size === 10 && postings.length === 20 &&
      reconciliation.expected_amount_minor === 5350 && reconciliation.actual_amount_minor === 5350,
      'final_totals');
  }

  var periods = new Map();
  table_('Accounting_Periods').rows.forEach(function(row) {
    var period = String(row.period);
    requireSyntheticResume_((period === '2026' || period === '2027') && !periods.has(period),
      'Accounting_Periods:unexpected_or_duplicate_row');
    periods.set(period, row);
  });
  var from = periods.get('2026');
  var to = periods.get('2027');
  var transitionId = deterministicId_('PER', '2026->2027');
  requireSyntheticResume_((!to || from) && (!requests.size || periods.size === 2), 'period_seed');
  if (from) {
    requireSyntheticResume_(from.transition_id === '' && from.opened_at === '' &&
      ((from.status === 'OPEN' && from.closed_at === '') ||
       (from.status === 'CLOSED' && !next && from.closed_at)), 'source_period');
  }
  if (to) {
    requireSyntheticResume_(to.status === 'OPEN' && to.opened_at === '' && to.closed_at === '' &&
      (to.transition_id === '' || (to.transition_id === transitionId && from.status === 'CLOSED')),
      'target_period');
  }

  if (next || !to.transition_id) {
    ['Account_Balances', 'Dashboard'].forEach(function(name) {
      requireSyntheticResume_(!table_(name).rows.length, name + ':unexpected_rows');
    });
  }
  var reconciliationIds = new Set();
  table_('Reconciliation').rows.forEach(function(row) {
    var scope = String(row.accounting_period);
    var validScope = row.reconciliation_run_id === syntheticFinalizationId_() ?
      scope === '2026' && to && to.transition_id : scope === 'ALL';
    requireSyntheticResume_(!next && !reconciliationIds.has(row.reconciliation_run_id) &&
      /^REC_[0-9a-f]{24}$/.test(row.reconciliation_run_id) && validScope &&
      row.status === 'PASS' && row.findings_json === '[]' &&
      row.expected_amount_minor === 5350 && row.actual_amount_minor === 5350 && row.difference_minor === 0,
      'Reconciliation:unexpected_or_duplicate_row');
    reconciliationIds.add(row.reconciliation_run_id);
  });
  return {
    completed: completed, next: next, periods: periods, transitionId: transitionId,
    sourceRows: [Array.from(requests.values()), Array.from(approvals.values()), Array.from(ledger.values()),
      postings, Array.from(periods.values())],
    progress: {
      completedFixtures: completed, totalFixtures: fixtures.length, ledgerRows: ledger.size,
      requestRows: requests.size, approvalRows: approvals.size, periodRows: periods.size,
      postingRows: postings.length, nextFixture: next ? next.fixture.payload.source_event_id : null,
      nextRequestStatus: next && next.request ? next.request.request_status : null,
      committedDebitMinor: reconciliation.expected_amount_minor,
      committedCreditMinor: reconciliation.actual_amount_minor,
      differenceMinor: reconciliation.difference_minor,
      transitionId: to && to.transition_id ? to.transition_id : null
    }
  };
}

function preflightSyntheticSandboxResume() {
  return withWriterLock_(function() {
    var state = inspectSyntheticResume_();
    console.log(JSON.stringify(Object.assign({
      status: 'RESUME_PREFLIGHT_PASS', auditRows: table_('Audit_Log').sheet.getLastRow() - 1
    }, state.progress)));
  });
}

function resumeSyntheticSandboxVerification() {
  return withWriterLock_(function() {
    var state = inspectSyntheticResume_();
    var auditBefore = table_('Audit_Log').sheet.getLastRow() - 1;
    var progress = state.progress;
    console.log(JSON.stringify(Object.assign({
      status: 'RESUME_STARTED', auditRowsBefore: auditBefore
    }, progress)));
    if (state.next) {
      ['2026', '2027'].forEach(function(period) {
        if (!state.periods.has(period)) appendObject_('Accounting_Periods', {period: period, status: 'OPEN'});
      });
      var next = state.next;
      var request = next.request || createTransactionRequest_(next.fixture.payload);
      if (request.request_status === 'PENDING_APPROVAL') {
        approveTransactionRequest_(request.request_id, 'APPROVE', 'synthetic-reviewer', 'sandbox check');
      }
      processApprovedTransactionLocked_(request.request_id);
      SpreadsheetApp.flush();
      var savedRequest = table_('Transaction_Requests').rows.find(function(row) {
        return row.request_id === request.request_id;
      });
      requireSyntheticResume_(savedRequest && savedRequest.request_status === 'POSTED', 'checkpoint_not_saved');
      console.log(JSON.stringify({
        status: 'FIXTURE_POSTED', fixture: progress.nextFixture, completedFixtures: state.completed + 1,
        totalFixtures: progress.totalFixtures, auditRowsBefore: auditBefore,
        auditRowsAfter: table_('Audit_Log').sheet.getLastRow() - 1
      }));
      return;
    }

    var balances = deriveCommittedBalances_('2026');
    requireSyntheticResume_(balances.ACCOUNTS_RECEIVABLE === 2400 &&
      balances.CUSTOMER_ADVANCES === -800 && balances.CUSTOMER_CREDITS === -200, 'opening_balances');
    // Rollover runs on a separate invocation after all fixture rows have been verified.
    if (!progress.transitionId) {
      var transition = executeApprovedAnnualTransition_('2026', '2027', 'synthetic-reviewer');
      requireSyntheticResume_(transition.transition_id === state.transitionId, 'transition_id');
      progress.transitionId = transition.transition_id;
      SpreadsheetApp.flush();
    }
    console.log(JSON.stringify(Object.assign({
      status: 'RESUME_COMPLETE', auditRowsBefore: auditBefore,
      auditRowsAfter: table_('Audit_Log').sheet.getLastRow() - 1
    }, progress)));
  });
}

function syntheticFinalizationId_() {
  return deterministicId_('REC', 'synthetic-verification:2026:finalization');
}

function syntheticFinalizationTimestamp_(value) {
  var timestamp = value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : value;
  if (typeof timestamp !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp) ||
      !Number.isFinite(Date.parse(timestamp)) || new Date(timestamp).toISOString() !== timestamp) {
    throw new Error('SANDBOX_FINALIZATION_UNSAFE:report_timestamp');
  }
  return timestamp;
}

function requireSyntheticFinalization_(condition, detail) {
  if (!condition) throw new Error('SANDBOX_FINALIZATION_UNSAFE:' + detail);
}

function syntheticFinalizationSourceDigest_() {
  var names = ['Transaction_Requests', 'Approval_Queue', 'Transaction_Ledger',
    'Posting_Entries', 'Accounting_Periods'];
  return hashText_(JSON.stringify(names.map(function(name) { return table_(name).rows; })));
}

function inspectSyntheticFinalization_() {
  var state = inspectSyntheticResume_();
  var progress = state.progress;
  var period = '2026';
  var runId = syntheticFinalizationId_();
  requireSyntheticFinalization_(progress.completedFixtures === 10 && progress.approvalRows === 10 &&
    progress.ledgerRows === 10 && progress.postingRows === 20 &&
    progress.transitionId === state.transitionId, 'checkpoint_incomplete');

  // Independent debit-minus-credit control balances for the ten fixtures.
  var expected = {
    ACCOUNTS_RECEIVABLE: 2400, CASH: 1150, CUSTOMER_ADVANCES: -800, CUSTOMER_CREDITS: -200,
    OPENING_BALANCE_EQUITY: -1000, OPERATING_EXPENSE: 50, SALES_REVENUE: -1600
  };
  var balances = deriveCommittedBalances_(period);
  var accounts = Object.keys(expected);
  requireSyntheticFinalization_(Object.keys(balances).length === accounts.length &&
    accounts.every(function(account) {
      return Number.isSafeInteger(balances[account]) && balances[account] === expected[account];
    }) && accounts.reduce(function(total, account) { return total + balances[account]; }, 0) === 0,
    'account_control_balances');

  var reconciliationRows = table_('Reconciliation').rows;
  var reconciliation = reconciliationRows.find(function(row) {
    return row.reconciliation_run_id === runId;
  });
  var timestamp = reconciliation ? syntheticFinalizationTimestamp_(reconciliation.execution_timestamp) : null;
  var storedBalances = new Set();
  table_('Account_Balances').rows.forEach(function(row) {
    requireSyntheticFinalization_(timestamp && accounts.indexOf(row.account_id) >= 0 &&
      !storedBalances.has(row.account_id) && String(row.as_of_period) === period &&
      row.balance_minor === balances[row.account_id] &&
      syntheticFinalizationTimestamp_(row.rebuilt_at) === timestamp, 'balance_report');
    storedBalances.add(row.account_id);
  });
  var dashboard = table_('Dashboard').rows;
  requireSyntheticFinalization_(dashboard.length === 0 || (timestamp && dashboard.length === 1 &&
    storedBalances.size === accounts.length && dashboard[0].metric_id === 'committed_transaction_count' &&
    dashboard[0].metric_value === progress.completedFixtures &&
    syntheticFinalizationTimestamp_(dashboard[0].as_of_timestamp) === timestamp), 'dashboard_report');

  var audit = table_('Audit_Log').rows;
  var auditId = deterministicId_('AUD', runId + ':finalized');
  var finalEvents = audit.filter(function(row) {
    return row.audit_id === auditId || row.event_type === 'SANDBOX_FINALIZATION_COMPLETED';
  });
  requireSyntheticFinalization_(!finalEvents.length || (finalEvents.length === 1 &&
    finalEvents[0].audit_id === auditId && finalEvents[0].correlation_id === runId &&
    finalEvents[0].event_type === 'SANDBOX_FINALIZATION_COMPLETED' && finalEvents[0].outcome === 'PASS' &&
    finalEvents[0].actor === 'synthetic-finalization' &&
    syntheticFinalizationTimestamp_(finalEvents[0].timestamp) >= timestamp && dashboard.length === 1),
    'finalization_audit');
  var source = state.periods.get(period);
  return {
    progress: progress, runId: runId, period: period, timestamp: timestamp, balances: balances,
    storedBalances: storedBalances, dashboardPresent: dashboard.length === 1,
    audit: audit, auditId: auditId, complete: finalEvents.length === 1,
    closedAt: source.closed_at, sourceDigest: hashText_(JSON.stringify(state.sourceRows)),
    reconciliationRows: reconciliationRows.length
  };
}

function reportSyntheticFinalization_(action) {
  try { return withWriterLock_(action); }
  catch (error) {
    var message = String(error.message);
    var split = message.indexOf(':');
    console.log(JSON.stringify({
      status: 'FINALIZATION_BLOCKED', findings: [{
        code: split < 0 ? message : message.slice(0, split),
        detail: split < 0 ? '' : message.slice(split + 1)
      }]
    }));
    throw error;
  }
}

function syntheticFinalizationOutput_(status, state, auditRowsBefore) {
  console.log(JSON.stringify(Object.assign({}, state.progress, {
    status: status, reconciliationStatus: 'PASS', reconciliationRunId: state.runId, asOfPeriod: state.period,
    executionTimestamp: state.timestamp, findings: [], accountBalances: state.balances,
    closedPeriod: state.period, closedAt: state.closedAt, openPeriod: '2027',
    sourceDigest: state.sourceDigest, auditRowsBefore: auditRowsBefore, auditRowsAfter: state.audit.length,
    auditDigest: hashText_(JSON.stringify(state.audit)),
    balanceRows: state.storedBalances.size, dashboardRows: state.dashboardPresent ? 1 : 0,
    reconciliationRows: state.reconciliationRows, finalizationRecordPresent: !!state.timestamp,
    addedAuditEvents: state.audit.length === auditRowsBefore ? [] : ['SANDBOX_FINALIZATION_COMPLETED'],
    complete: state.complete
  })));
}

function preflightSyntheticSandboxFinalization() {
  return reportSyntheticFinalization_(function() {
    var state = inspectSyntheticFinalization_();
    syntheticFinalizationOutput_('FINALIZATION_PREFLIGHT_PASS', state, state.audit.length);
  });
}

function finalizeSyntheticSandboxVerification() {
  return reportSyntheticFinalization_(function() {
    var state = inspectSyntheticFinalization_();
    if (state.complete) {
      syntheticFinalizationOutput_('FINALIZATION_ALREADY_COMPLETE', state, state.audit.length);
      return;
    }
    // The reconciliation row anchors the timestamp for interrupted or repeated writes.
    var timestamp = state.timestamp || nowIso_();
    if (!state.timestamp) {
      appendObject_('Reconciliation', {
        reconciliation_run_id: state.runId, execution_timestamp: timestamp, accounting_period: state.period,
        status: 'PASS', expected_amount_minor: state.progress.committedDebitMinor,
        actual_amount_minor: state.progress.committedCreditMinor, difference_minor: state.progress.differenceMinor,
        findings_json: '[]'
      });
    }
    Object.keys(state.balances).sort().forEach(function(account) {
      if (!state.storedBalances.has(account)) {
        appendObject_('Account_Balances', {
          account_id: account, balance_minor: state.balances[account],
          as_of_period: state.period, rebuilt_at: timestamp
        });
      }
    });
    if (!state.dashboardPresent) {
      appendObject_('Dashboard', {
        metric_id: 'committed_transaction_count', metric_value: state.progress.completedFixtures,
        as_of_timestamp: timestamp
      });
    }
    SpreadsheetApp.flush();
    var saved = inspectSyntheticFinalization_();
    requireSyntheticFinalization_(saved.sourceDigest === state.sourceDigest &&
      saved.storedBalances.size === Object.keys(state.balances).length &&
      saved.dashboardPresent && JSON.stringify(saved.audit) === JSON.stringify(state.audit), 'write_verification');
    // The audit marker is written only when the derived rows have been read back and verified.
    var auditEvent = {
      audit_id: state.auditId, correlation_id: state.runId, event_type: 'SANDBOX_FINALIZATION_COMPLETED',
      actor: 'synthetic-finalization', timestamp: nowIso_(), outcome: 'PASS',
      evidence_summary: '2026: 10 committed transactions, 20 postings, 5350 cents per side, 7 balances'
    };
    appendObject_('Audit_Log', auditEvent);
    SpreadsheetApp.flush();
    saved.audit = table_('Audit_Log').rows;
    var last = saved.audit[saved.audit.length - 1];
    requireSyntheticFinalization_(saved.audit.length === state.audit.length + 1 &&
      JSON.stringify(saved.audit.slice(0, state.audit.length)) === JSON.stringify(state.audit) &&
      Object.keys(auditEvent).every(function(key) {
        return (key === 'timestamp' ? syntheticFinalizationTimestamp_(last[key]) : last[key]) === auditEvent[key];
      }), 'audit_verification');
    saved.complete = true;
    syntheticFinalizationOutput_('FINALIZATION_COMPLETE', saved, state.audit.length);
  });
}

function replaySyntheticCommittedPosting() {
  return reportSyntheticFinalization_(function() {
    var state = inspectSyntheticFinalization_();
    var requestId = deterministicId_('REQ', 'synthetic-verification:event-0');
    var replay = processApprovedTransactionLocked_(requestId);
    requireSyntheticFinalization_(replay.status === 'POSTED' && replay.duplicate === true &&
      replay.transaction_id === deterministicId_('TX', 'synthetic-verification:event-0') &&
      syntheticFinalizationSourceDigest_() === state.sourceDigest &&
      JSON.stringify(table_('Audit_Log').rows) === JSON.stringify(state.audit), 'committed_replay');
    console.log(JSON.stringify({
      status: 'COMMITTED_REPLAY_VERIFIED', duplicate: true, transactionId: replay.transaction_id,
      sourceDigest: state.sourceDigest, auditRows: state.audit.length
    }));
  });
}
