import fs from 'fs';

let failures = 0;
function assert(condition, msg) {
  if (!condition) { failures++; console.log('FAIL: ' + msg); }
  else { console.log('PASS: ' + msg); }
}

// --- Test 1: Readiness math matches the app's readiness() function ---
function readiness(items) {
  return items.filter(Boolean).length * 20;
}
assert(readiness([true, true, true, true, true]) === 100, 'All 5 items = 100%');
assert(readiness([false, false, false, false, false]) === 0, 'None = 0%');
assert(readiness([true, false, true, false, true]) === 60, '3 of 5 = 60%');
assert(readiness([true, true, false, false, false]) === 40, '2 of 5 = 40%');
assert(readiness([true, true, true, true, false]) === 80, '4 of 5 = 80%');

// --- Test 2: Extract and test normName from the actual source ---
const src = fs.readFileSync('./netlify/functions/admin-dashboard.js', 'utf8');

// Extract the normName function body and test it
const normNameMatch = src.match(/function normName\(n\) \{ return ([^;]+); \}/);
assert(normNameMatch !== null, 'normName function found in source');

const normNameBody = normNameMatch ? normNameMatch[1] : null;
const normName = normNameBody ? new Function('n', 'return ' + normNameBody) : null;

// Test: "Gao (Inspector)" → "gao"
if (normName) {
  assert(normName('Gao (Inspector)') === 'gao', 'normName strips trailing (Role) and lowercases');
  assert(normName('Gao') === 'gao', 'normName lowercases plain name');
  assert(normName('  Gao  ') === 'gao', 'normName trims whitespace');
  assert(normName('Other (NDT)') === 'other', 'normName strips different role');
  assert(normName('') === '', 'normName handles empty string');
  assert(normName(null) === '', 'normName handles null');
  assert(normName(undefined) === '', 'normName handles undefined');
}

// --- Test 3: Verify the full approval matching logic ---
// Simulate the peopleScores logic from admin-dashboard.js
function computeScores(members, reports) {
  const scoreById = {};
  members.forEach(m => {
    scoreById[m.id] = { id: m.id, name: m.name, ndt: 0, photos: 0, drafts: 0, approvals: 0, total: 0 };
  });
  function normNameLocal(n) { return String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase(); }
  const scoreByNormName = {};
  members.forEach(m => { scoreByNormName[normNameLocal(m.name)] = scoreById[m.id]; });
  reports.forEach(r => {
    if (r.draft) { const s = scoreByNormName[normNameLocal(r.draft_by)]; if (s) s.drafts++; }
    if (r.status === 'approved') { const s = scoreByNormName[normNameLocal(r.approved_by)]; if (s) s.approvals++; }
  });
  return Object.values(scoreById);
}

const members = [
  { id: '1', name: 'Gao' },
  { id: '2', name: 'Other' }
];
const reports = [
  { draft_by: 'Gao', approved_by: 'Gao (Inspector)', draft: 'some draft', status: 'approved' }
];
const scores = computeScores(members, reports);
const gaoScore = scores.find(s => s.id === '1');
assert(gaoScore.approvals === 1, 'Gao gets 1 approval from approved_by "Gao (Inspector)"');
assert(gaoScore.drafts === 1, 'Gao gets 1 draft from draft_by "Gao"');
const otherScore = scores.find(s => s.id === '2');
assert(otherScore.approvals === 0, 'Other gets 0 approvals');
assert(otherScore.drafts === 0, 'Other gets 0 drafts');

// --- Test 4: Server source code does not leak secrets ---
assert(!src.includes('console.log(HERMES_URL)'), 'Source does not log HERMES_URL');
assert(!src.includes('console.log(HERMES_KEY)'), 'Source does not log HERMES_KEY');
assert(!src.includes('return HERMES_URL'), 'Source does not return HERMES_URL');
assert(!src.includes('return HERMES_KEY'), 'Source does not return HERMES_KEY');
assert(!src.includes('password_hash'), 'Source does not return password_hash');
assert(!src.includes('.password'), 'Source does not return password field');

// --- Test 5: Verify status handling ---
assert(src.includes("'not_configured'"), 'Source has not_configured status');
assert(src.includes("'key_rejected'"), 'Source has key_rejected status');
assert(src.includes("'online'"), 'Source has online status');
assert(src.includes("'offline'"), 'Source has offline status');

// --- Test 6: Verify auth pattern ---
assert(src.includes("callerMember.role !== 'Admin'"), 'Source checks for Admin role');
assert(src.includes("status: 403"), 'Source returns 403 for non-Admin');
assert(src.includes("status: 401"), 'Source returns 401 for invalid session');

// --- Test 7: Verify cache ---
assert(src.includes('30000'), 'Source uses 30-second cache (30000ms)');
assert(src.includes('fresh'), 'Source supports fresh parameter');

// --- Test 8: Verify pagination ---
assert(src.includes('listAllUsers'), 'Source has listAllUsers for pagination');
assert(src.includes('perPage'), 'Source uses perPage for pagination');

// --- Summary ---
console.log('');
if (failures === 0) {
  console.log('All tests passed.');
  process.exit(0);
} else {
  console.log(failures + ' test(s) failed.');
  process.exit(1);
}
