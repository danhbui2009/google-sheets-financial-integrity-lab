var WORKSHEET_HEADERS = {
  Config:['key','value','description'], Accounts:['account_id','account_name','account_type','normal_balance'], Customers:['customer_id','display_name','status'],
  Transaction_Requests:['request_id','idempotency_key','source_system','source_event_id','transaction_type','customer_id','amount_minor','currency','effective_date','accounting_period','payload_hash','request_status','requested_by','requested_at','approval_required','approved_by','approved_at','processing_attempts','last_error_code','posted_transaction_id','original_transaction_id'],
  Approval_Queue:['request_id','payload_hash','decision','reviewer_id','decision_timestamp','reason'],
  Transaction_Ledger:['transaction_id','idempotency_key','source_event_id','transaction_type','customer_id','amount_minor','currency','effective_date','accounting_period','payload_hash','posting_status','posting_entry_count','original_transaction_id','created_at','committed_at','correlation_id'],
  Posting_Entries:['posting_id','transaction_id','account_id','customer_id','debit_minor','credit_minor','currency','effective_date','accounting_period'],
  Account_Balances:['account_id','balance_minor','as_of_period','rebuilt_at'],
  Reconciliation:['reconciliation_run_id','execution_timestamp','accounting_period','status','expected_amount_minor','actual_amount_minor','difference_minor','findings_json'],
  Accounting_Periods:['period','status','transition_id','opened_at','closed_at'],
  Audit_Log:['audit_id','correlation_id','request_id','transaction_id','event_type','previous_status','new_status','actor','timestamp','outcome','error_code','evidence_summary'],
  Dashboard:['metric_id','metric_value','as_of_timestamp']
};
var VALID_TRANSACTION_TYPES = ['OPENING_BALANCE','INVOICE_CHARGE','PAYMENT_RECEIVED','ADVANCE_PAYMENT','CUSTOMER_CREDIT','CREDIT_APPLICATION','REFUND','OPERATING_EXPENSE','ADJUSTMENT','REVERSAL'];
function initializeAuthorizedBlankWorkbook() {
  var ss=SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(WORKSHEET_HEADERS).forEach(function(name){var sh=ss.getSheetByName(name);if(!sh)sh=ss.insertSheet(name);var last=sh.getLastRow();if(last===0){sh.getRange(1,1,1,WORKSHEET_HEADERS[name].length).setValues([WORKSHEET_HEADERS[name]]);sh.setFrozenRows(1);}else{validateSheetHeader_(sh,name);}});
  return {status:'INITIALIZED_NON_DESTRUCTIVELY',sheets:Object.keys(WORKSHEET_HEADERS)};
}
function validateWorkbookSchema() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(),errors=[];
  Object.keys(WORKSHEET_HEADERS).forEach(function(name){var sh=ss.getSheetByName(name);if(!sh){errors.push('MISSING_SHEET:'+name);return;}try{validateSheetHeader_(sh,name);}catch(e){errors.push(String(e.message));}});
  return {status:errors.length?'FAIL':'PASS',errors:errors};
}
function validateSheetHeader_(sheet,name) {
  if(sheet.getLastRow()<1)throw new Error('MISSING_HEADER:'+name);
  var actual=sheet.getRange(1,1,1,WORKSHEET_HEADERS[name].length).getValues()[0];
  if(JSON.stringify(actual)!==JSON.stringify(WORKSHEET_HEADERS[name]))throw new Error('HEADER_MISMATCH:'+name);
}
function table_(name) {
  var sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);if(!sh)throw new Error('MISSING_SHEET:'+name);
  validateSheetHeader_(sh,name);var values=sh.getDataRange().getValues(),headers=values.shift();
  return {sheet:sh,headers:headers,rows:values.map(function(row,index){var obj={_row:index+2};headers.forEach(function(h,i){obj[h]=row[i];});return obj;})};
}
function appendObject_(name,obj) {var t=table_(name);t.sheet.appendRow(t.headers.map(function(h){return obj[h]===undefined?'':obj[h];}));}
function updateObject_(name,row,obj) {var t=table_(name);t.sheet.getRange(row,1,1,t.headers.length).setValues([t.headers.map(function(h){return obj[h]===undefined?'':obj[h];})]);}
function hashText_(text) {return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(function(b){var n=(b+256)%256;return ('0'+n.toString(16)).slice(-2);}).join('');}
function canonicalEffectiveDate_(value) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error('INVALID_EFFECTIVE_DATE');
    var timezone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    value = Utilities.formatDate(value, timezone, 'yyyy-MM-dd');
  }
  if (typeof value !== 'string' || value.length !== 10 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.slice(0, 4) === '0000') {
    throw new Error('INVALID_EFFECTIVE_DATE');
  }
  // Validate calendar components after resolving the workbook date.
  var parsed = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.getUTCDate() !== Number(value.slice(8))) {
    throw new Error('INVALID_EFFECTIVE_DATE');
  }
  return value;
}
function canonicalPayload_(p) {return JSON.stringify({transaction_type:p.transaction_type,customer_id:p.customer_id||null,amount_minor:p.amount_minor,currency:p.currency||'USD',effective_date:canonicalEffectiveDate_(p.effective_date),accounting_period:String(p.accounting_period),original_transaction_id:p.original_transaction_id||null});}
function deterministicId_(prefix,text) {return prefix+'_'+hashText_(text).slice(0,24);}
function nowIso_(){return new Date().toISOString();}
function approvalRequired_(type,amountMinor) {var protectedTypes=['REFUND','ADJUSTMENT','REVERSAL'];var rows=table_('Config').rows,configured=rows.filter(function(x){return x.key==='approval_threshold_minor';})[0],threshold=configured?Number(configured.value):100000;if(!Number.isSafeInteger(threshold)||threshold<0)throw new Error('INVALID_APPROVAL_THRESHOLD');return protectedTypes.indexOf(type)>=0||amountMinor>threshold;}
function logAudit_(event,fields) {fields=fields||{};appendObject_('Audit_Log',{audit_id:deterministicId_('AUD',nowIso_()+event+Math.random()),correlation_id:fields.correlation_id||fields.request_id||'system',request_id:fields.request_id||'',transaction_id:fields.transaction_id||'',event_type:event,previous_status:fields.previous_status||'',new_status:fields.new_status||'',actor:fields.actor||'system',timestamp:nowIso_(),outcome:fields.outcome||'SUCCESS',error_code:fields.error_code||'',evidence_summary:fields.evidence_summary||''});}

function withWriterLock_(action) {
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(5000))throw new Error('LOCK_TIMEOUT');
  try { return action(); }
  finally { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}
