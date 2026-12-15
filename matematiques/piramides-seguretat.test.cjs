'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const security = require('./piramides-seguretat.js');
const appsScript = fs.readFileSync(require.resolve('./piramides-ranking-apps-script.gs'), 'utf8');
const server = {};
vm.createContext(server);
vm.runInContext(appsScript, server);

function fakeCrypto() {
  let next = 0;
  return {
    getRandomValues(bytes) {
      for (let index = 0; index < bytes.length; index++) bytes[index] = next++ & 255;
      return bytes;
    }
  };
}

const profile = {name: 'Àlies', school: 'Escola', schoolTown: 'Vila', grade: '5è'};
const proof = {
  puzzleIndex: 1,
  baseValues: [1, 2, 3, 4],
  levelMode: 'mixed',
  decimal: false,
  clues: ['0:0', '0:3', '1:1', '1:2'],
  special93: false,
  marquezMode: false,
  elapsedMs: 12000,
  timedBonusEligible: true,
  hadError: false
};

test('session identifiers use cryptographic randomness and separate nonce material', () => {
  const session = security.createSession(profile, fakeCrypto());
  assert.match(session.sessionId, /^[0-9a-f]{32}$/);
  assert.match(session.clientNonce, /^[0-9a-f]{64}$/);
  assert.notEqual(session.sessionId, session.clientNonce);
  assert.throws(() => security.createSession(profile, {}), /identificadors segurs/);
});

test('a proof submission carries puzzle evidence and never a client score', () => {
  const session = {...security.createSession(profile, fakeCrypto()), sessionToken: 'server-ticket'};
  const submission = security.createSubmission(session, [proof], fakeCrypto());
  assert.equal(submission.protocolVersion, security.protocolVersion);
  assert.equal(submission.action, 'submitPyramidProofs');
  assert.equal(submission.proofs[0].baseValues.join(','), '1,2,3,4');
  assert.equal('score' in submission, false);
  assert.equal('totalPoints' in submission, false);
  assert.equal(security.isQueuedSubmission({id: submission.submissionId, payload: submission}), true);
  assert.equal(security.isQueuedSubmission({id: 'legacy', payload: {name: 'X', school: 'Y', score: 999999}}), false);
  assert.equal(security.createSubmission(session,
    Array.from({length: security.maxProofsPerSubmission}, (_, index) =>
      ({...proof, puzzleIndex: index + 1})), fakeCrypto()).proofs.length, 50);
  assert.throws(() => security.createSubmission(session,
    Array.from({length: security.maxProofsPerSubmission + 1}, () => proof), fakeCrypto()), /sessió verificada/i);
});

test('malformed, excessive, and inconsistent puzzle proofs are rejected', () => {
  for (const invalid of [
    {...proof, baseValues: [1, 2, 3]},
    {...proof, elapsedMs: -1},
    {...proof, levelMode: 'impossible'},
    {...proof, score: 999999},
    {...proof, totalPoints: 999999},
    {...proof, special93: true}
  ]) {
    assert.throws(() => security.normalizeProof(invalid), /prova|repte 93/i);
  }
});

test('session seed yields reproducible but sequence-separated puzzle randomness', () => {
  const first = security.createPuzzleRandom(123456, 2);
  const repeated = security.createPuzzleRandom(123456, 2);
  const next = security.createPuzzleRandom(123456, 3);
  assert.deepEqual(Array.from({length: 5}, first), Array.from({length: 5}, repeated));
  assert.notDeepEqual(Array.from({length: 5}, security.createPuzzleRandom(123456, 2)),
    Array.from({length: 5}, next));
});

test('server simulation recomputes seeded puzzle bases and score from proof fields', () => {
  const random = security.createPuzzleRandom(123456, 3);
  const clientBase = Array.from({length: 4}, () => 1 + Math.floor(random() * 9));
  const serverBase = server.expectedVerifiedBase(123456, 3, 'mixed', false);
  assert.equal(clientBase.join(','), Array.from(serverBase).join(','));
  const serverProof = server.normalizeVerifiedProof({...proof, puzzleIndex:3, baseValues:clientBase});
  assert.equal(server.verifiedProofPoints(serverProof, 0).points, 1116);
  assert.throws(() => server.normalizeVerifiedProof({...serverProof, score:999999}), /incorrecta/i);
});

test('gift claims use an idempotency identifier, not a local done flag or score', () => {
  const claim = security.createGiftClaim(profile, fakeCrypto());
  assert.match(claim.claimId, /^[0-9a-f]{32}$/);
  assert.equal(claim.profile.school, profile.school);
  assert.equal('done' in claim, false);
  assert.equal('score' in claim, false);
});
