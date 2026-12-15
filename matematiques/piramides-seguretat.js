(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MadukaPyramidSecurity = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  const protocolVersion = 'piramides-proof-v1';
  const maxProofsPerSubmission = 50;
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
      seed: null,
      expiresAt: '',
      nextPuzzleIndex: 0,
      proofs: []
    };
  }

  function createPuzzleRandom(seed, puzzleIndex) {
    let state = (Number(seed) ^ Math.imul(Number(puzzleIndex), 0x9e3779b9)) >>> 0;
    if (!state) state = 0x6d2b79f5;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 0x100000000;
    };
  }

  function normalizeProof(proof) {
    if (!proof || !Number.isSafeInteger(proof.puzzleIndex) || proof.puzzleIndex < 1 ||
        !Array.isArray(proof.baseValues) || proof.baseValues.length !== 4 ||
        !proof.baseValues.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 99) ||
        !levels.has(proof.levelMode) || typeof proof.decimal !== 'boolean' ||
        !Array.isArray(proof.clues) || !proof.clues.every(value => typeof value === 'string' && /^[0-3]:[0-3]$/.test(value)) ||
        typeof proof.special93 !== 'boolean' || typeof proof.marquezMode !== 'boolean' ||
        !Number.isSafeInteger(proof.elapsedMs) || proof.elapsedMs < 0 || proof.elapsedMs > 86400000 ||
        typeof proof.timedBonusEligible !== 'boolean' || typeof proof.hadError !== 'boolean' ||
        Object.prototype.hasOwnProperty.call(proof, 'score') ||
        Object.prototype.hasOwnProperty.call(proof, 'totalPoints')) {
      throw new TypeError('Prova de piràmide incorrecta.');
    }
    if (proof.special93 && (!proof.marquezMode || proof.decimal || proof.baseValues.join(',') !== '11,11,12,13')) {
      throw new TypeError('La prova del repte 93 no coincideix amb el tauler oficial.');
    }
    return {
      puzzleIndex: proof.puzzleIndex,
      baseValues: [...proof.baseValues],
      levelMode: proof.levelMode,
      decimal: proof.decimal,
      clues: [...new Set(proof.clues)],
      special93: proof.special93,
      marquezMode: proof.marquezMode,
      elapsedMs: proof.elapsedMs,
      timedBonusEligible: proof.timedBonusEligible,
      hadError: proof.hadError
    };
  }

  function createSubmission(session, proofs, cryptoApi) {
    if (!session?.sessionToken || !session.sessionId || !session.clientNonce ||
        !Array.isArray(proofs) || !proofs.length || proofs.length > maxProofsPerSubmission) {
      throw new TypeError('Cal una sessió verificada i entre 1 i 50 proves.');
    }
    return {
      protocolVersion,
      action: 'submitPyramidProofs',
      sessionId: session.sessionId,
      clientNonce: session.clientNonce,
      sessionToken: session.sessionToken,
      submissionId: secureHex(16, cryptoApi),
      profile: {...session.profile},
      proofs: proofs.map(normalizeProof)
    };
  }

  function isQueuedSubmission(item) {
    const payload = item?.payload;
    return typeof item?.id === 'string' && !!payload &&
      payload.protocolVersion === protocolVersion &&
      payload.action === 'submitPyramidProofs' &&
      /^[a-f0-9]{32}$/.test(payload.submissionId || '') &&
      item.id === payload.submissionId &&
      /^[a-f0-9]{32}$/.test(payload.sessionId || '') &&
      /^[a-f0-9]{64}$/.test(payload.clientNonce || '') &&
      typeof payload.sessionToken === 'string' &&
      !!payload.sessionToken &&
      payload.profile && typeof payload.profile.name === 'string' &&
      typeof payload.profile.school === 'string' &&
      Array.isArray(payload.proofs) && payload.proofs.length > 0 &&
      payload.proofs.length <= maxProofsPerSubmission &&
      payload.proofs.every(proof => {
        try { normalizeProof(proof); return true; } catch { return false; }
      }) &&
      !Object.prototype.hasOwnProperty.call(payload, 'score') &&
      !Object.prototype.hasOwnProperty.call(payload, 'totalPoints');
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
    maxProofsPerSubmission,
    createSession,
    createPuzzleRandom,
    normalizeProof,
    createSubmission,
    isQueuedSubmission,
    createGiftClaim
  };
});
