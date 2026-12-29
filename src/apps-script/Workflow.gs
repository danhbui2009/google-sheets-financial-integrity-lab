function createTransactionRequest(payload) {
  return withWriterLock_(function() { return createTransactionRequest_(payload); });
}
function createTransactionRequest_(payload) {
  var schema=validateWorkbookSchema();if(schema.status!=='PASS')throw new Error('SCHEMA_INVALID');
  if(VALID_TRANSACTION_TYPES.indexOf(payload.transaction_type)<0)throw new Error('INVALID_TRANSACTION_TYPE');
  if(!Number.isSafeInteger(payload.amount_minor)||payload.amount_minor<=0||payload.currency!=='USD')throw new Error('INVALID_AMOUNT_OR_CURRENCY');
  if(!payload.source_system||!payload.source_event_id)throw new Error('INVALID_EVENT_OR_DATE');
  if(payload.transaction_type==='REVERSAL'&&!payload.original_transaction_id)throw new Error('ORIGINAL_TRANSACTION_REQUIRED');
  var effectiveDate=canonicalEffectiveDate_(payload.effective_date);
  var key=payload.source_system+':'+payload.source_event_id,hash=hashText_(canonicalPayload_(Object.assign({},payload,{effective_date:effectiveDate}))),t=table_('Transaction_Requests');
  var existing=t.rows.filter(function(r){return r.idempotency_key===key;})[0];
  if(existing){if(existing.payload_hash!==hash){logAudit_('IDEMPOTENCY_CONFLICT',{request_id:existing.request_id,outcome:'REJECTED',error_code:'IDEMPOTENCY_CONFLICT'});throw new Error('IDEMPOTENCY_CONFLICT');}logAudit_('DUPLICATE_ATTEMPT',{request_id:existing.request_id});return existing;}
  var required=approvalRequired_(payload.transaction_type,payload.amount_minor);
  var request={request_id:deterministicId_('REQ',key),idempotency_key:key,source_system:payload.source_system,source_event_id:payload.source_event_id,transaction_type:payload.transaction_type,customer_id:payload.customer_id||'',amount_minor:payload.amount_minor,currency:'USD',effective_date:effectiveDate,accounting_period:String(payload.accounting_period),payload_hash:hash,request_status:'PENDING_APPROVAL',requested_by:payload.requested_by||'local-owner',requested_at:nowIso_(),approval_required:required,approved_by:'',approved_at:'',processing_attempts:0,last_error_code:'',posted_transaction_id:'',original_transaction_id:payload.original_transaction_id||''};
  appendObject_('Transaction_Requests',request);logAudit_('REQUEST_CREATED',{request_id:request.request_id,actor:request.requested_by});return request;
}
function approveTransactionRequest(requestId,decision,reviewerId,reason) {
  return withWriterLock_(function() { return approveTransactionRequest_(requestId,decision,reviewerId,reason); });
}
function approveTransactionRequest_(requestId,decision,reviewerId,reason) {
  var t=table_('Transaction_Requests'),r=t.rows.filter(function(x){return x.request_id===requestId;})[0];if(!r)throw new Error('REQUEST_NOT_FOUND');
  if(decision!=='APPROVE'&&decision!=='REJECT')throw new Error('INVALID_DECISION');if(!reviewerId||reviewerId===r.requested_by)throw new Error('SEPARATION_OF_DUTIES_REQUIRED');
  if(r.request_status!=='PENDING_APPROVAL')throw new Error('INVALID_APPROVAL_STATE');appendObject_('Approval_Queue',{request_id:requestId,payload_hash:r.payload_hash,decision:decision,reviewer_id:reviewerId,decision_timestamp:nowIso_(),reason:reason||''});
  r.request_status=decision==='APPROVE'?'APPROVED':'REJECTED';if(decision==='APPROVE'){r.approved_by=reviewerId;r.approved_at=nowIso_();}updateObject_('Transaction_Requests',r._row,r);logAudit_(decision==='APPROVE'?'APPROVAL':'REJECTION',{request_id:requestId,actor:reviewerId,outcome:decision});return r;
}
function postingRules_(r,txid) {
  var a=r.amount_minor,c=r.customer_id,base=function(account,debit,credit){return {posting_id:deterministicId_('POST',txid+':'+account),transaction_id:txid,account_id:account,customer_id:c,debit_minor:debit,credit_minor:credit,currency:'USD',effective_date:r.effective_date,accounting_period:r.accounting_period};};
  var rules={OPENING_BALANCE:[base('ACCOUNTS_RECEIVABLE',a,0),base('OPENING_BALANCE_EQUITY',0,a)],INVOICE_CHARGE:[base('ACCOUNTS_RECEIVABLE',a,0),base('SALES_REVENUE',0,a)],PAYMENT_RECEIVED:[base('CASH',a,0),base('ACCOUNTS_RECEIVABLE',0,a)],ADVANCE_PAYMENT:[base('CASH',a,0),base('CUSTOMER_ADVANCES',0,a)],CUSTOMER_CREDIT:[base('SALES_REVENUE',a,0),base('CUSTOMER_CREDITS',0,a)],CREDIT_APPLICATION:[base('CUSTOMER_CREDITS',a,0),base('ACCOUNTS_RECEIVABLE',0,a)],REFUND:[base('CUSTOMER_CREDITS',a,0),base('CASH',0,a)],OPERATING_EXPENSE:[base('OPERATING_EXPENSE',a,0),base('CASH',0,a)],ADJUSTMENT:[base('ACCOUNTS_RECEIVABLE',a,0),base('OPENING_BALANCE_EQUITY',0,a)]};
  if(r.transaction_type==='REVERSAL'){var ledger=table_('Transaction_Ledger').rows,original=ledger.filter(function(x){return x.transaction_id===r.original_transaction_id;})[0];if(!original||original.posting_status!=='COMMITTED')throw new Error('REVERSAL_TARGET_NOT_COMMITTED');if(Number(original.amount_minor)!==Number(r.amount_minor))throw new Error('REVERSAL_AMOUNT_MISMATCH');if(ledger.some(function(x){return x.transaction_id!==txid&&x.original_transaction_id===original.transaction_id;}))throw new Error('TRANSACTION_ALREADY_REVERSED');return table_('Posting_Entries').rows.filter(function(p){return p.transaction_id===original.transaction_id;}).map(function(p){var entry=base(p.account_id,Number(p.credit_minor),Number(p.debit_minor));entry.customer_id=p.customer_id;return entry;});}
  return rules[r.transaction_type];
}
function processApprovedTransaction(requestId) {
  return processApprovedTransaction_(requestId);
}
function processApprovedTransaction_(requestId, afterPostingWrite) {
  var lock=LockService.getScriptLock();if(!lock.tryLock(5000)){logAudit_('LOCK_CONTENTION',{request_id:requestId,outcome:'RETRY',error_code:'LOCK_TIMEOUT'});throw new Error('LOCK_TIMEOUT');}
  try { return processApprovedTransactionLocked_(requestId, afterPostingWrite); }
  finally { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}

function processApprovedTransactionLocked_(requestId, afterPostingWrite) {
  try {
    var t=table_('Transaction_Requests'),r=t.rows.filter(function(x){return x.request_id===requestId;})[0];if(!r)throw new Error('REQUEST_NOT_FOUND');
    if(r.request_status==='POSTED')return {status:'POSTED',transaction_id:r.posted_transaction_id,duplicate:true};if(r.request_status!=='APPROVED'&&r.request_status!=='FAILED_RETRYABLE'&&r.request_status!=='PROCESSING')throw new Error('REQUEST_NOT_APPROVED');
    var approval=table_('Approval_Queue').rows.slice().reverse().find(function(a){return a.request_id===requestId;});
    if(!approval||approval.decision!=='APPROVE'||approval.reviewer_id!==r.approved_by||
       approval.payload_hash!==r.payload_hash)throw new Error('APPROVAL_INVALID');
    r.effective_date=canonicalEffectiveDate_(r.effective_date);
    if(hashText_(canonicalPayload_(r))!==r.payload_hash)throw new Error('APPROVAL_INVALID');
    var period=table_('Accounting_Periods').rows.filter(function(x){return String(x.period)===String(r.accounting_period);})[0];if(!period||period.status!=='OPEN')throw new Error('PERIOD_NOT_OPEN');
    var txid=deterministicId_('TX',r.idempotency_key),ledger=table_('Transaction_Ledger'),tx=ledger.rows.filter(function(x){return x.transaction_id===txid;})[0];
    if(tx&&tx.payload_hash!==r.payload_hash){r.request_status='FAILED_REVIEW_REQUIRED';r.last_error_code='PROCESSING_RECORD_CONFLICT';updateObject_('Transaction_Requests',r._row,r);throw new Error('PROCESSING_RECORD_CONFLICT');}
    r.request_status='PROCESSING';r.processing_attempts=Number(r.processing_attempts||0)+1;updateObject_('Transaction_Requests',r._row,r);logAudit_('PROCESSING_STARTED',{request_id:requestId});
    if(!tx){tx={transaction_id:txid,idempotency_key:r.idempotency_key,source_event_id:r.source_event_id,transaction_type:r.transaction_type,customer_id:r.customer_id,amount_minor:r.amount_minor,currency:'USD',effective_date:r.effective_date,accounting_period:r.accounting_period,payload_hash:r.payload_hash,posting_status:'PROCESSING',posting_entry_count:2,original_transaction_id:r.original_transaction_id||'',created_at:nowIso_(),committed_at:'',correlation_id:r.request_id};appendObject_('Transaction_Ledger',tx);tx=table_('Transaction_Ledger').rows.filter(function(x){return x.transaction_id===txid;})[0];}
    var expected=postingRules_(r,txid);expected.forEach(function(p){var postings=table_('Posting_Entries'),exists=postings.rows.filter(function(x){return x.posting_id===p.posting_id;})[0];if(exists){if(exists.transaction_id!==p.transaction_id||exists.account_id!==p.account_id||Number(exists.debit_minor)!==p.debit_minor||Number(exists.credit_minor)!==p.credit_minor)throw new Error('POSTING_CONTENT_CONFLICT');}else {if(tx.posting_status==='COMMITTED')throw new Error('POSTING_CONTENT_CONFLICT');appendObject_('Posting_Entries',p);if(afterPostingWrite)afterPostingWrite();}});
    var check=table_('Posting_Entries').rows.filter(function(x){return x.transaction_id===txid;});var debit=0,credit=0;check.forEach(function(p){debit+=Number(p.debit_minor);credit+=Number(p.credit_minor);});if(check.length!==expected.length||debit!==credit)throw new Error('POSTING_SET_INVALID');
    var alreadyCommitted=tx.posting_status==='COMMITTED';
    if(!alreadyCommitted){
      tx.posting_status='COMMITTED';tx.posting_entry_count=check.length;tx.committed_at=nowIso_();
      updateObject_('Transaction_Ledger',tx._row,tx);
    }
    r.posted_transaction_id=txid;r.request_status='POSTED';updateObject_('Transaction_Requests',r._row,r);logAudit_('POSTING_COMPLETED',{request_id:requestId,transaction_id:txid,evidence_summary:check.length+' balanced entries'});return {status:'POSTED',transaction_id:txid,duplicate:false};
  } catch(e) {try{var q=table_('Transaction_Requests').rows.filter(function(x){return x.request_id===requestId;})[0];if(q&&q.request_status==='PROCESSING'){q.request_status=/CONFLICT|POSTING_SET_INVALID/.test(e.message)?'FAILED_REVIEW_REQUIRED':'FAILED_RETRYABLE';q.last_error_code=String(e.message);updateObject_('Transaction_Requests',q._row,q);}logAudit_('PROCESSING_FAILURE',{request_id:requestId,outcome:'FAILURE',error_code:String(e.message)});}catch(ignore){}throw e;}
}
function runRecoveryInspection() {var t=table_('Transaction_Requests');return t.rows.filter(function(r){return r.request_status==='PROCESSING'||r.request_status==='FAILED_RETRYABLE'||r.request_status==='FAILED_REVIEW_REQUIRED';}).map(function(r){var txid=deterministicId_('TX',r.idempotency_key),tx=table_('Transaction_Ledger').rows.filter(function(x){return x.transaction_id===txid;})[0];return {request_id:r.request_id,status:r.request_status,transaction_id:txid,ledger_status:tx?tx.posting_status:'MISSING',action:tx&&tx.posting_status==='COMMITTED'?'SYNC_REQUEST_STATUS':'RETRY_OR_MANUAL_REVIEW'};});}
function runReconciliation(accountingPeriod,recordRun) {
  var allLedger=table_('Transaction_Ledger').rows;
  var ledger=allLedger.filter(function(t){return t.posting_status==='COMMITTED'&&(!accountingPeriod||String(t.accounting_period)===String(accountingPeriod));}),posts=table_('Posting_Entries').rows,findings=[],debit=0,credit=0,ids={};
  ledger.forEach(function(tx){var group=posts.filter(function(p){return p.transaction_id===tx.transaction_id;});if(group.length!==Number(tx.posting_entry_count))findings.push({code:'POSTING_COUNT_MISMATCH',transaction_id:tx.transaction_id,expected:Number(tx.posting_entry_count),actual:group.length});var d=0,c=0;group.forEach(function(p){d+=Number(p.debit_minor);c+=Number(p.credit_minor);if(ids[p.posting_id])findings.push({code:'DUPLICATE_POSTING_ID',posting_id:p.posting_id});ids[p.posting_id]=true;});debit+=d;credit+=c;if(d!==c)findings.push({code:'UNBALANCED_TRANSACTION',transaction_id:tx.transaction_id,difference_minor:d-c});});
  posts.forEach(function(p){if(!allLedger.some(function(t){return t.transaction_id===p.transaction_id;}))findings.push({code:'ORPHAN_POSTING',posting_id:p.posting_id});});
  var result={reconciliation_run_id:deterministicId_('REC',nowIso_()),execution_timestamp:nowIso_(),accounting_period:accountingPeriod||'ALL',status:findings.length?'FAIL':'PASS',expected_amount_minor:debit,actual_amount_minor:credit,difference_minor:debit-credit,findings:findings};
  if(recordRun!==false){appendObject_('Reconciliation',{reconciliation_run_id:result.reconciliation_run_id,execution_timestamp:result.execution_timestamp,accounting_period:result.accounting_period,status:result.status,expected_amount_minor:debit,actual_amount_minor:credit,difference_minor:debit-credit,findings_json:JSON.stringify(findings)});logAudit_('RECONCILIATION_COMPLETED',{outcome:result.status,evidence_summary:findings.length+' findings'});}return result;
}
function previewAnnualTransition(fromPeriod,toPeriod) {
  var recon=runReconciliation(fromPeriod,false),requests=table_('Transaction_Requests').rows.filter(function(r){return String(r.accounting_period)===String(fromPeriod)&&['PROCESSING','FAILED_RETRYABLE','FAILED_REVIEW_REQUIRED'].indexOf(r.request_status)>=0;});
  var balances=deriveCommittedBalances_(fromPeriod);return {from:String(fromPeriod),to:String(toPeriod),reconciliation_status:recon.status,unresolved_requests:requests.map(function(r){return r.request_id;}),opening_balances:balances,ready:recon.status==='PASS'&&requests.length===0};
}
function executeApprovedAnnualTransition(fromPeriod,toPeriod,approvedBy) {
  return withWriterLock_(function() { return executeApprovedAnnualTransition_(fromPeriod,toPeriod,approvedBy); });
}
function executeApprovedAnnualTransition_(fromPeriod,toPeriod,approvedBy) {
  var periods=table_('Accounting_Periods'),existing=periods.rows.filter(function(p){return String(p.period)===String(toPeriod);})[0],preview=previewAnnualTransition(fromPeriod,toPeriod);if(existing&&existing.transition_id)return {status:'ALREADY_EXECUTED',transition_id:existing.transition_id};if(!approvedBy)throw new Error('TRANSITION_APPROVAL_REQUIRED');if(!preview.ready)throw new Error('TRANSITION_BLOCKED');
  var source=periods.rows.filter(function(p){return String(p.period)===String(fromPeriod);})[0];if(source){if(source.status!=='CLOSED'||!source.closed_at){source.status='CLOSED';source.closed_at=nowIso_();updateObject_('Accounting_Periods',source._row,source);}}else appendObject_('Accounting_Periods',{period:String(fromPeriod),status:'CLOSED',transition_id:'',opened_at:'',closed_at:nowIso_()});
  var result={transition_id:deterministicId_('PER',String(fromPeriod)+'->'+String(toPeriod)),from:String(fromPeriod),to:String(toPeriod),opening_balances:preview.opening_balances,approved_by:approvedBy};if(existing){existing.transition_id=result.transition_id;updateObject_('Accounting_Periods',existing._row,existing);}else appendObject_('Accounting_Periods',{period:String(toPeriod),status:'OPEN',transition_id:result.transition_id,opened_at:nowIso_(),closed_at:''});logAudit_('PERIOD_TRANSITION',{actor:approvedBy,evidence_summary:result.transition_id});return result;
}
function deriveCommittedBalances_(asOfPeriod) {var out={},posts=table_('Posting_Entries').rows;table_('Transaction_Ledger').rows.filter(function(t){return t.posting_status==='COMMITTED'&&(!asOfPeriod||String(t.accounting_period)<=String(asOfPeriod));}).forEach(function(tx){posts.filter(function(p){return p.transaction_id===tx.transaction_id;}).forEach(function(p){out[p.account_id]=(out[p.account_id]||0)+Number(p.debit_minor)-Number(p.credit_minor);});});return out;}
function refreshDerivedReports() {var balances=deriveCommittedBalances_();Object.keys(balances).forEach(function(account){var t=table_('Account_Balances'),row=t.rows.filter(function(x){return x.account_id===account&&x.as_of_period==='ALL';})[0],item={account_id:account,balance_minor:balances[account],as_of_period:'ALL',rebuilt_at:nowIso_()};if(row)updateObject_('Account_Balances',row._row,item);else appendObject_('Account_Balances',item);});var d=table_('Dashboard'),count=table_('Transaction_Ledger').rows.filter(function(t){return t.posting_status==='COMMITTED';}).length,metric=d.rows.filter(function(x){return x.metric_id==='committed_transaction_count';})[0],summary={metric_id:'committed_transaction_count',metric_value:count,as_of_timestamp:nowIso_()};if(metric)updateObject_('Dashboard',metric._row,summary);else appendObject_('Dashboard',summary);return {status:'REFRESHED',account_balances:balances};}
