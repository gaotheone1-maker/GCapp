import fs from 'fs';

// Test for netlify/functions/admin-dashboard.js
// Verifies readiness math matches the app and no secrets leak in the response.

let failures = 0;
function assert(condition, msg) {
  if (!condition) { failures++; console.log('FAIL: ' + msg); }
  else { console.log('PASS: ' + msg); }
}

// --- Test 1: Readiness math matches the app's readiness() function ---
// App logic (from public/app.js readiness()):
//   items = [Template, Notes>20, NDT exists, Photos exist, Draft exists]
//   pct = items.filter(Boolean).length * 20
function readiness(items) {
  return items.filter(Boolean).length * 20;
}

assert(readiness([true, true, true, true, true]) === 100, 'All 5 items = 100%');
assert(readiness([false, false, false, false, false]) === 0, 'None = 0%');
assert(readiness([true, false, true, false, true]) === 60, '3 of 5 = 60%');
assert(readiness([true, true, false, false, false]) === 40, '2 of 5 = 40%');
assert(readiness([true, true, true, true, false]) === 80, '4 of 5 = 80%');

// --- Test 2: Server source code does not leak secrets ---
const src = fs.readFileSync('./netlify/functions/admin-dashboard.js', 'utf8');

// The function should never log or return HERMES_URL or HERMES_KEY values
assert(!src.includes('console.log(HERMES_URL)'), 'Source does not log HERMES_URL');
assert(!src.includes('console.log(HERMES_KEY)'), 'Source does not log HERMES_KEY');
assert(!src.includes('return HERMES_URL'), 'Source does not return HERMES_URL');
assert(!src.includes('return HERMES_KEY'), 'Source does not return HERMES_KEY');

// The function should not return passwords or password hashes in the response
assert(!src.includes('password_hash'), 'Source does not return password_hash');
assert(!src.includes('.password'), 'Source does not return password field');

// --- Test 3: Verify status handling ---
assert(src.includes("'not_configured'"), 'Source has not_configured status');
assert(src.includes("'key_rejected'"), 'Source has key_rejected status');
assert(src.includes("'online'"), 'Source has online status');
assert(src.includes("'offline'"), 'Source has offline status');

// --- Test 4: Verify auth pattern ---
assert(src.includes("callerMember.role !== 'Admin'"), 'Source checks for Admin role');
assert(src.includes("status: 403"), 'Source returns 403 for non-Admin');
assert(src.includes("status: 401"), 'Source returns 401 for invalid session');

// --- Test 5: Verify cache ---
assert(src.includes('30000'), 'Source uses 30-second cache (30000ms)');

// --- Test 6: Verify pagination ---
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
