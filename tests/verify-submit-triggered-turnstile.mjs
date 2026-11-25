/**
 * Verification test for Submit-Triggered Cloudflare Turnstile Verification & Performance Optimizations.
 * 
 * Verifies:
 * 1. Initial State: Widget is unrendered/inactive on initial mount.
 * 2. Preconnect & DNS-Prefetch: index.html contains non-duplicate Cloudflare resource hints.
 * 3. Race-Safe Onload: index.html declares onload callback and TurnstileWidget uses event listener without polling.
 * 4. Ref Interface: TurnstileWidget exposes imperative verify(), reset(), and remove().
 * 5. Lifecycle Differentiation:
 *    - reset() re-arms existing widget via turnstile.reset(widgetId) preserving warm iframe.
 *    - remove() tears down widget via turnstile.remove(widgetId) and unmounts container.
 * 6. Form Validation First: Client validation executes before Turnstile in both forms.
 * 7. In-Flight Protection: In-flight submission guards prevent duplicate submissions.
 * 8. Cleanup & Reset: Success/dismissal calls remove(); retryable failure calls reset().
 * 9. Verification Failure Abort: Verification failure prevents lead submission.
 * 10. Canonical Contract: public_lead action preserved.
 */

import assert from 'node:assert';
import fs from 'node:fs';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ FAIL: ${name}`);
    console.error(`    ${err.message}`);
  }
}

console.log('--- Submit-Triggered Cloudflare Turnstile Verification & Optimizations Suite ---\n');

const widgetPath = fs.existsSync('src/website/components/ui/TurnstileWidget.jsx')
  ? 'src/website/components/ui/TurnstileWidget.jsx'
  : 'src/components/ui/TurnstileWidget.jsx';
const modalPath = fs.existsSync('src/website/components/ui/AppointmentModal.jsx')
  ? 'src/website/components/ui/AppointmentModal.jsx'
  : 'src/components/ui/AppointmentModal.jsx';
const contactPath = fs.existsSync('src/website/pages/Contact.jsx')
  ? 'src/website/pages/Contact.jsx'
  : 'src/pages/Contact.jsx';

const htmlSrc = fs.readFileSync('index.html', 'utf8');
const widgetSrc = fs.readFileSync(widgetPath, 'utf8');
const modalSrc = fs.readFileSync(modalPath, 'utf8');
const contactSrc = fs.readFileSync(contactPath, 'utf8');

console.log('[Suite 1: Resource Hints & Race-Safe Script Onload]');

test('1. index.html contains preconnect and dns-prefetch for challenges.cloudflare.com without duplicates', () => {
  const dnsPrefetchMatches = htmlSrc.match(/rel="dns-prefetch"\s+href="https:\/\/challenges\.cloudflare\.com"/g) || [];
  const preconnectMatches = htmlSrc.match(/rel="preconnect"\s+href="https:\/\/challenges\.cloudflare\.com"/g) || [];
  
  assert(dnsPrefetchMatches.length === 1, `Expected exactly 1 dns-prefetch hint, found ${dnsPrefetchMatches.length}`);
  assert(preconnectMatches.length === 1, `Expected exactly 1 preconnect hint, found ${preconnectMatches.length}`);
});

test('2. index.html configures explicit onload=onTurnstileLoaded callback safely before script', () => {
  assert(htmlSrc.includes('window.onTurnstileLoaded = function'), 'Must define window.onTurnstileLoaded');
  assert(htmlSrc.includes('onload=onTurnstileLoaded'), 'Script URL must declare onload=onTurnstileLoaded');
  const callbackDefIndex = htmlSrc.indexOf('window.onTurnstileLoaded = function');
  const scriptTagIndex = htmlSrc.indexOf('onload=onTurnstileLoaded');
  assert(callbackDefIndex < scriptTagIndex, 'Callback definition must precede script inclusion');
});

test('3. TurnstileWidget uses event-driven onload initialization without any setInterval polling loop', () => {
  assert(!widgetSrc.includes('setInterval'), 'TurnstileWidget must NOT contain any setInterval polling loop');
  assert(widgetSrc.includes("window.addEventListener('turnstile:loaded'"), 'Must register turnstile:loaded listener');
  assert(widgetSrc.includes("window.removeEventListener('turnstile:loaded'"), 'Must cleanly remove event listener');
});

console.log('\n[Suite 2: Lifecycle Management & Warm-Iframe Retry]');

test('4. TurnstileWidget does not auto-render on mount (isRequested defaults to false)', () => {
  assert(widgetSrc.includes('const [isRequested, setIsRequested] = useState(false)'), 'isRequested must default to false');
  assert(widgetSrc.includes('if (!isRequested) {\n    return null;\n  }'), 'Must return null when !isRequested');
});

test('5. TurnstileWidget exposes imperative verify(), reset(), and remove() via ref', () => {
  assert(widgetSrc.includes('verify: handleVerify'), 'Must expose verify');
  assert(widgetSrc.includes('reset: handleReset'), 'Must expose reset');
  assert(widgetSrc.includes('remove: handleRemove'), 'Must expose remove');
});

test('6. handleReset uses turnstile.reset(widgetId) to preserve warm iframe for retries', () => {
  const resetFnIndex = widgetSrc.indexOf('const handleReset = useCallback(');
  const resetCallIndex = widgetSrc.indexOf('window.turnstile.reset(widgetIdRef.current)', resetFnIndex);
  assert(resetCallIndex > -1, 'handleReset must invoke window.turnstile.reset');
});

test('7. handleRemove uses turnstile.remove(widgetId) and unmounts container for success and dismissal', () => {
  const removeFnIndex = widgetSrc.indexOf('const handleRemove = useCallback(');
  const removeCallIndex = widgetSrc.indexOf('window.turnstile.remove(widgetIdRef.current)', removeFnIndex);
  const setIsRequestedIndex = widgetSrc.indexOf('setIsRequested(false)', removeFnIndex);
  assert(removeCallIndex > -1, 'handleRemove must invoke window.turnstile.remove');
  assert(setIsRequestedIndex > -1, 'handleRemove must unmount container');
});

console.log('\n[Suite 3: Form Integration, Validation Precedence & Protection]');

test('8. AppointmentModal validates fields BEFORE triggering Turnstile', () => {
  const submitFnIndex = modalSrc.indexOf('const handleSubmit = async');
  const validateNameIndex = modalSrc.indexOf("validateField('fullName'", submitFnIndex);
  const verifyCallIndex = modalSrc.indexOf('turnstileRef.current.verify()', submitFnIndex);
  
  assert(submitFnIndex > -1, 'handleSubmit must exist');
  assert(validateNameIndex > submitFnIndex, 'Field validation must exist in handleSubmit');
  assert(verifyCallIndex > validateNameIndex, 'verify() must be called AFTER field validation');
});

test('9. Contact page validates fields BEFORE triggering Turnstile', () => {
  const submitFnIndex = contactSrc.indexOf('const handleSubmit = async');
  const validateNameIndex = contactSrc.indexOf("validateField('name'", submitFnIndex);
  const verifyCallIndex = contactSrc.indexOf('turnstileRef.current.verify()', submitFnIndex);
  
  assert(submitFnIndex > -1, 'handleSubmit must exist');
  assert(validateNameIndex > submitFnIndex, 'Field validation must exist in handleSubmit');
  assert(verifyCallIndex > validateNameIndex, 'verify() must be called AFTER field validation');
});

test('10. Both forms call remove() on success/dismissal and reset() on retryable failure', () => {
  assert(modalSrc.includes('turnstileRef.current.remove()'), 'AppointmentModal must call remove on success/dismissal');
  assert(contactSrc.includes('turnstileRef.current.remove()'), 'Contact page must call remove on success/dismissal');
  assert(modalSrc.includes('turnstileRef.current.reset()'), 'AppointmentModal must call reset on error');
  assert(contactSrc.includes('turnstileRef.current.reset()'), 'Contact page must call reset on error');
});

test('11. Both components guard against duplicate in-flight submissions', () => {
  assert(modalSrc.includes('if (isSubmittingRef.current) return;'), 'AppointmentModal must check isSubmittingRef');
  assert(contactSrc.includes('if (isSubmittingRef.current) return;'), 'Contact page must check isSubmittingRef');
});

test('12. Canonical public_lead action is preserved for backend contract compatibility', () => {
  assert(widgetSrc.includes("action = 'public_lead'"), 'Default action must be public_lead');
  assert(widgetSrc.includes('action: action'), 'action option must be passed to render');
});

console.log('\n[Suite 4: Advanced Performance Configuration]');

test('13. retry is configured as "never" to avoid 8-second background polling delays', () => {
  assert(widgetSrc.includes("retry: 'never'"), 'Must pass retry: "never" to turnstile.render');
});

test('14. refresh-expired is configured as "manual" for controlled token lifecycle', () => {
  assert(widgetSrc.includes("'refresh-expired': 'manual'"), 'Must pass "refresh-expired": "manual" to turnstile.render');
});

test('15. response-field is configured as false to avoid redundant hidden DOM inputs', () => {
  assert(widgetSrc.includes("'response-field': false"), 'Must pass "response-field": false to turnstile.render');
});

test('16. Retry lifecycle resets warm widget and clears previous token', () => {
  assert(widgetSrc.includes('window.turnstile.reset(widgetIdRef.current)'), 'Must call window.turnstile.reset on retry');
  assert(modalSrc.includes("setTurnstileToken('')"), 'AppointmentModal must clear token on failure');
  assert(contactSrc.includes("setTurnstileToken('')"), 'Contact must clear token on failure');
});

console.log('\n========================================');
console.log(`Verification Tests: ${passed}/${passed + failed} Passed`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
