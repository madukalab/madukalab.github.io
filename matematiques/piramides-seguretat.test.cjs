'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const security = require('./piramides-seguretat.js');
const appsScript = fs.readFileSync(require.resolve('./piramides-ranking-apps-script.gs'), 'utf8');
const server = {
  Utilities: {
    DigestAlgorithm: {SHA_256: 'SHA_256'},
    Charset: {UTF_8: 'UTF-8'},
    computeDigest(_algorithm, value) {
      let hash = 2166136261;
      for (const character of String(value)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
      return [(hash >>> 24) & 255, (hash >>> 16) & 255, (hash >>> 8) & 255, hash & 255];
    }
  }
};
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
const challenge = {
  challengeId: 'a'.repeat(32),
  puzzleIndex: 1,
  baseValues: [1, 2, 3, 4],
  levelMode: 'mixed',
  decimal: false,
  clues: ['0:0', '0:3', '1:1', '1:2'],
  special93: false,
  marquezMode: false,
  timedMode: true,
  expiresAt: new Date(Date.now() + 60_000).toISOString()
};
const solution = [1, 2, 3, 4, 3, 5, 7, 8, 12, 20];

test('session identifiers and challenge request IDs use cryptographic randomness', () => {
  const crypto = fakeCrypto();
  const session = security.createSession(profile, crypto);
  assert.match(session.sessionId, /^[0-9a-f]{32}$/);
  assert.match(session.clientNonce, /^[0-9a-f]{64}$/);
  assert.match(session.challengeRequestId, /^[0-9a-f]{32}$/);
  assert.notEqual(session.sessionId, session.clientNonce);
  assert.throws(() => security.createSession(profile, {}), /identificadors segurs/);
});

test('the client accepts only well-formed, unexpired server challenges', () => {
  assert.equal(security.isServerChallenge(challenge), true);
  assert.equal('seed' in challenge, false);
  assert.equal(security.isServerChallenge({...challenge, challengeId: 'bad'}), false);
  assert.equal(security.isServerChallenge({...challenge, expiresAt: new Date(0).toISOString()}), false);
  assert.equal(security.isServerChallenge({...challenge, baseValues: [1, 2, 3]}), false);
});

test('completion sends a solution proof but no client score, time, error, or bonus claims', () => {
  const crypto = fakeCrypto();
  const session = {...security.createSession(profile, crypto), sessionToken: 'server-ticket'};
  const submission = security.createSubmission(session, challenge, solution, {
    levelMode: 'mixed', timedMode: true, marquezMode: false
  }, crypto);
  assert.equal(submission.protocolVersion, 'piramides-challenge-v2');
  assert.equal(submission.action, 'completePuzzleChallenge');
  assert.deepEqual(submission.solution, solution);
  for (const field of [
    'score', 'totalPoints', 'elapsedMs', 'startedAt', 'completedAt',
    'hadError', 'timedBonusEligible', 'bonus', 'special93', 'seed'
  ]) assert.equal(Object.hasOwn(submission, field), false);
  assert.equal(security.isQueuedSubmission({
    id: submission.submissionId, puzzleIndex: challenge.puzzleIndex,
    payload: submission, failures: 0
  }), true);
  assert.equal(security.isQueuedSubmission({
    id: submission.submissionId, puzzleIndex: challenge.puzzleIndex,
    payload: {...submission, elapsedMs: 0}, failures: 0
  }), false);
});

test('server validates the puzzle solution and derives elapsed time from its issue/completion timestamps', () => {
  const serverChallenge = {
    challengeId: challenge.challengeId,
    puzzleIndex: challenge.puzzleIndex,
    baseValues: challenge.baseValues,
    levelMode: challenge.levelMode,
    decimal: challenge.decimal,
    clues: challenge.clues,
    special93: challenge.special93,
    marquezMode: challenge.marquezMode,
    timedMode: challenge.timedMode,
    expiresAt: challenge.expiresAt
  };
  assert.deepEqual(Array.from(server.expectedVerifiedSolution(serverChallenge)), solution);
  assert.equal(server.verifiedSolutionMatches(serverChallenge, solution), true);
  assert.equal(server.verifiedSolutionMatches(serverChallenge, [...solution.slice(0, 9), 999]), false);

  const issuedAt = new Date(Date.now() - 6000).toISOString();
  assert.equal(server.verifiedChallengeElapsedMs(issuedAt, Date.parse(issuedAt) + 6000), 6000);
  assert.throws(() => server.verifiedChallengeElapsedMs(issuedAt, Date.parse(issuedAt) + 4999), /temps permès/i);
  assert.throws(() => server.verifiedChallengeElapsedMs(issuedAt, Date.parse(issuedAt) + 900_001), /temps permès/i);

  const crypto = fakeCrypto();
  const session = {...security.createSession(profile, crypto), sessionToken: 'server-ticket'};
  const payload = security.createSubmission(session, challenge, solution, {
    levelMode: 'mixed', timedMode: true, marquezMode: false
  }, crypto);
  for (const forged of [
    {...payload, elapsedMs: 0},
    {...payload, hadError: false},
    {...payload, bonus: 999999},
    {...payload, startedAt: new Date(0).toISOString()}
  ]) {
    assert.throws(() => server.normalizeVerifiedChallengeCompletion(forged), /incorrecte|temps ni bonus/i);
  }
});

test('server-scored points use only the validated server duration and challenge settings', () => {
  const short = server.verifiedChallengePoints(challenge, 6000);
  const long = server.verifiedChallengePoints(challenge, 60_000);
  assert.ok(short > long);
  assert.ok(Number.isSafeInteger(short));
  assert.equal(server.VERIFIED_CHALLENGE_MIN_MS, 5000);
  assert.equal(server.VERIFIED_CHALLENGE_TTL_MS, 15 * 60 * 1000);
});

test('idempotency fingerprints bind the solution and next-challenge settings', () => {
  const completion = {
    challengeId: challenge.challengeId,
    solution,
    nextLevelMode: 'mixed',
    nextTimedMode: true,
    nextMarquezMode: false
  };
  const fingerprint = server.verifiedRequestFingerprint('b'.repeat(32), completion);
  assert.equal(fingerprint, server.verifiedRequestFingerprint('b'.repeat(32), completion));
  assert.notEqual(fingerprint, server.verifiedRequestFingerprint('b'.repeat(32), {
    ...completion, solution: [...solution.slice(0, 9), 999]
  }));
  assert.notEqual(fingerprint, server.verifiedRequestFingerprint('b'.repeat(32), {
    ...completion, nextLevelMode: 'decimal'
  }));
});

test('gift claims use an idempotency identifier, not a local done flag or score', () => {
  const claim = security.createGiftClaim(profile, fakeCrypto());
  assert.match(claim.claimId, /^[0-9a-f]{32}$/);
  assert.equal(claim.profile.school, profile.school);
  assert.equal('done' in claim, false);
  assert.equal('score' in claim, false);
});
