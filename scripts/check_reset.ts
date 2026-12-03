/** Forgot-password rules. Run: npm run check:reset */
import assert from 'node:assert/strict'
import { passwordProblem } from '../src/lib/password.ts'
import { cooldownLeft, isEmail, NEUTRAL_MESSAGE, OFFLINE_MESSAGE, parseResetLink, resetReply, WAIT_MESSAGE } from '../src/lib/reset.ts'

// Link parsing: only type=recovery with a token.
assert.deepEqual(parseResetLink('?reset=1&token_hash=abc123&type=recovery'), { tokenHash: 'abc123' })
for (const search of [
  '',
  '?reset=1',
  '?reset=1&type=recovery',
  '?reset=1&type=recovery&token_hash=',
  '?token_hash=abc123',
  '?token_hash=abc123&type=signup',
  '?token_hash=abc123&type=Recovery',
]) {
  assert.equal(parseResetLink(search), null, search)
}

assert.ok(isEmail(' someone@example.edu '))
for (const bad of ['', 'someone', 'someone@', '@example.edu', 'someone@example', 'a b@example.edu']) assert.ok(!isEmail(bad), bad)

// The same words whether or not the account exists.
assert.equal(resetReply(null), NEUTRAL_MESSAGE)
assert.equal(resetReply({ status: 400, code: 'user_not_found' }), NEUTRAL_MESSAGE)
assert.equal(resetReply({ status: 500, code: 'unexpected_failure' }), NEUTRAL_MESSAGE)
assert.equal(resetReply({ status: 429 }), WAIT_MESSAGE)
assert.equal(resetReply({ code: 'over_email_send_rate_limit' }), WAIT_MESSAGE)
assert.equal(resetReply({ status: 0 }), OFFLINE_MESSAGE)

// 60 second cooldown, counted down in whole seconds.
assert.equal(cooldownLeft(null, 5_000), 0)
assert.equal(cooldownLeft(1_000, 1_000), 60)
assert.equal(cooldownLeft(1_000, 1_001), 60)
assert.equal(cooldownLeft(1_000, 31_000), 30)
assert.equal(cooldownLeft(1_000, 60_999), 1)
assert.equal(cooldownLeft(1_000, 61_000), 0)
assert.equal(cooldownLeft(1_000, 999_000), 0)

// Password rules as the reset page calls them: no current password or name is known there.
const problem = (next: string) => passwordProblem(next, '', '', 'gagan.cse@example.edu')
assert.equal(problem('long-enough-1'), null)
assert.match(problem('short12')!, /at least 8/)
assert.equal(problem('x'.repeat(8)), null)
assert.equal(problem('x'.repeat(72)), null)
assert.match(problem('x'.repeat(73))!, /at most 72/)
// The server counts bytes: 37 two-byte letters are 74.
assert.match(problem('é'.repeat(37))!, /at most 72/)
assert.match(problem('Gagan.CSE')!, /email/)

console.log('Reset checks passed.')
