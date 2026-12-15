(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MadukaPyramidSecurity = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  const protocolVersion = 'piramides-challenge-v2';
  const levels = new Set(['base', 'mixed', 'decimal', 'decimal-mixed']);
  const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');

  function secureHex(byteCount, cryptoApi = globalThis.crypto) {
    if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
      throw new Error('Aquest navegador no permet generar identificadors segurs.');
    }
    return hex(cryptoApi.getRandomValues(new Uint8Array(byteCount)));
  }

  function createSession(profile, cryptoApi) {
    return {
      protocolVersion,
      sessionId: secureHex(16, cryptoApi),
      clientNonce: secureHex(32, cryptoApi),
      profile: {
        name: String(profile.name || ''),
        school: String(profile.school || ''),
        schoolTown: String(profile.schoolTown || ''),
        grade: String(profile.grade || '')
      },
      sessionToken: '',
      expiresAt: '',
      currentChallenge: null,
      challengeRequestId: secureHex(16, cryptoApi),
      proofs: []
    };
  }

  function createChallengeRequestId(cryptoApi) {
    return secureHex(16, cryptoApi);
  }

  function isServerChallenge(challenge) {
    return !!challenge &&
      /^[a-f0-9]{32}$/.test(challenge.challengeId || '') &&
      Number.isSafeInteger(challenge.puzzleIndex) && challenge.puzzleIndex >= 1 &&
      challenge.puzzleIndex <= 300 &&
      Array.isArray(challenge.baseValues) && challenge.baseValues.length === 4 &&
      challenge.baseValues.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 99) &&
      levels.has(challenge.levelMode) &&
      challenge.decimal === ['decimal', 'decimal-mixed'].includes(challenge.levelMode) &&
      Array.isArray(challenge.clues) && challenge.clues.length === 4 &&
      challenge.clues.every(value => typeof value === 'string' && /^[0-3]:[0-3]$/.test(value)) &&
      typeof challenge.special93 === 'boolean' &&
      typeof challenge.marquezMode === 'boolean' &&
      typeof challenge.timedMode === 'boolean' &&
      Number.isFinite(Date.parse(challenge.expiresAt)) &&
      Date.parse(challenge.expiresAt) > Date.now();
  }

  function createSubmission(session, challenge, solution, nextSettings, cryptoApi) {
    if (!session?.sessionToken || !session.sessionId || !session.clientNonce ||
        !challenge || !/^[a-f0-9]{32}$/.test(challenge.challengeId || '') ||
        !Number.isSafeInteger(challenge.puzzleIndex) || challenge.puzzleIndex < 1 ||
        !Array.isArray(solution) || solution.length !== 10 ||
        !solution.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 100000) ||
        !levels.has(nextSettings?.levelMode) || typeof nextSettings.timedMode !== 'boolean' ||
        typeof nextSettings.marquezMode !== 'boolean') {
      throw new TypeError('Cal una sessió verificada i un repte del servidor.');
    }
    return {
      protocolVersion,
      action: 'completePuzzleChallenge',
      sessionId: session.sessionId,
      clientNonce: session.clientNonce,
      sessionToken: session.sessionToken,
      submissionId: secureHex(16, cryptoApi),
      challengeId: challenge.challengeId,
      solution: solution.slice(),
      profile: {...session.profile},
      nextLevelMode: nextSettings.levelMode,
      nextTimedMode: nextSettings.timedMode,
      nextMarquezMode: nextSettings.marquezMode
    };
  }

  function isQueuedSubmission(item) {
    const payload = item?.payload;
    return typeof item?.id === 'string' && !!payload &&
      payload.protocolVersion === protocolVersion &&
      payload.action === 'completePuzzleChallenge' &&
      /^[a-f0-9]{32}$/.test(payload.submissionId || '') &&
      /^[a-f0-9]{32}$/.test(payload.challengeId || '') &&
      item.id === payload.submissionId &&
      /^[a-f0-9]{32}$/.test(payload.sessionId || '') &&
      /^[a-f0-9]{64}$/.test(payload.clientNonce || '') &&
      typeof payload.sessionToken === 'string' &&
      !!payload.sessionToken &&
      payload.profile && typeof payload.profile.name === 'string' &&
      typeof payload.profile.school === 'string' &&
      levels.has(payload.nextLevelMode) && typeof payload.nextTimedMode === 'boolean' &&
      typeof payload.nextMarquezMode === 'boolean' &&
      Array.isArray(payload.solution) && payload.solution.length === 10 &&
      payload.solution.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 100000) &&
      Number.isSafeInteger(item.puzzleIndex) && item.puzzleIndex > 0 &&
      !['score', 'totalPoints', 'elapsedMs', 'duration', 'hadError', 'timedBonusEligible',
        'bonus', 'special93', 'baseValues', 'proofs', 'seed', 'answers',
        'startedAt', 'completedAt'].some(key =>
        Object.prototype.hasOwnProperty.call(payload, key));
  }

  function createGiftClaim(profile, cryptoApi) {
    return {
      protocolVersion,
      claimId: secureHex(16, cryptoApi),
      profile: {
        name: String(profile.name || ''),
        school: String(profile.school || ''),
        schoolTown: String(profile.schoolTown || ''),
        grade: String(profile.grade || '')
      }
    };
  }

  return {
    protocolVersion,
    createSession,
    createChallengeRequestId,
    isServerChallenge,
    createSubmission,
    isQueuedSubmission,
    createGiftClaim
  };
});
