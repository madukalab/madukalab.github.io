const DAILY_PRIZE_POINTS = 50000;
const ADVENT_PRIZE_POINTS = 100000;
const DAILY_BEST_KEY = 'MADUKA_PYRAMID_DAILY_BEST_V1';
const SCHOOL_DIRECTORY_SHEET = 'Escoles';
const WEEKLY_REWARDS = [100000, 50000, 25000];
const WEEKLY_START = '2026-12-07';

const INITIAL_SCHOOLS = [
  ["Escola Parc de l'Aigua", 'Lleida'],
  ['Escola Sant Ramon', 'Pla de Santa Maria'],
  ['Escola Ginesta', 'Vilanova i la Geltrú']
];

// ==================================================
// FULL PRINCIPAL
// ==================================================

function getSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);

  if (!sheet) sheet = spreadsheet.insertSheet(SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      'Àlies', 'Escola', 'Punts', 'Actualització',
      'Classe', 'Última participació', 'Última puntuació',
      'Saldo escolar inicial'
    ]);
  } else {
    const headers = sheet.getRange(1, 5, 1, 4).getValues()[0];
    const expected = [
      'Classe',
      'Última participació',
      'Última puntuació',
      'Saldo escolar inicial'
    ];

    if (expected.some((value, i) => headers[i] !== value)) {
      sheet.getRange(1, 5, 1, 4).setValues([expected]);
    }
  }

  return sheet;
}

function isoDate(value) {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toISOString()
    : null;
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function normalize(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ');
}

function identity(name, school) {
  return JSON.stringify([
    normalize(name).toLocaleLowerCase('ca'),
    normalize(school).toLocaleLowerCase('ca')
  ]);
}

function readEntries(sheet) {
  if (sheet.getLastRow() < 2) return [];

  const contributions = readSessionTotals();

  return sheet
    .getRange(2, 1, sheet.getLastRow() - 1, 8)
    .getValues()
    .map(([name, school, score, updated, grade, lastPlayed, lastScore, baseline]) => ({
      name: String(name),
      school: String(school),
      grade: String(grade || ''),
      score: Number(score),

      schoolScore: isSchoolBonus(name)
        ? Number(score)
        : (baseline === '' ? Number(score) : Number(baseline)) +
          (contributions.get(identity(name, school)) || 0),

      updatedAt: isoDate(updated),
      lastPlayedAt: isoDate(lastPlayed) || isoDate(updated),

      lastScore: Number.isSafeInteger(Number(lastScore)) &&
        Number(lastScore) > 0
        ? Number(lastScore)
        : !isoDate(lastPlayed) ? Number(score) : null
    }))
    .filter(entry =>
      Number.isFinite(entry.score) && entry.score > 0
    )
    .sort((a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name, 'ca')
    );
}

// ==================================================
// APORTACIONS ESCOLARS ACUMULADES
// ==================================================

function sessionSheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet();

  let sheet = book.getSheetByName('Partides acumulades');

  if (!sheet) {
    sheet = book.insertSheet('Partides acumulades');
  }

  if (!sheet.getLastRow()) {
    sheet.appendRow([
      'ID partida',
      'Àlies',
      'Escola',
      'Punts',
      'Actualització'
    ]);
  }

  return sheet;
}

function readSessionTotals() {
  const sheet = sessionSheet();
  const totals = new Map();

  if (sheet.getLastRow() < 2) return totals;

  const rows = sheet
    .getRange(2, 1, sheet.getLastRow() - 1, 5)
    .getValues();

  for (const [id, name, school, score] of rows) {
    const key = identity(name, school);

    totals.set(
      key,
      (totals.get(key) || 0) + Number(score)
    );
  }

  return totals;
}

function saveSession(id, name, school, score, now) {
  const sheet = sessionSheet();

  const last = sheet.getLastRow();
  const match = last > 1 && sheet.getRange(2, 1, last - 1, 1)
    .createTextFinder(id).matchEntireCell(true).matchCase(true)
    .useRegularExpression(false).findNext();
  if (match) {
    const index = match.getRow() - 2;
    const row = sheet.getRange(index + 2, 1, 1, 4).getValues()[0];
    if (identity(row[1], row[2]) !== identity(name, school)) {
      throw new Error(
        'ID de partida associat a un altre jugador'
      );
    }

    if (score > Number(row[3])) {
      sheet.getRange(index + 2, 4, 1, 2)
        .setValues([[score, now]]);
    }

  } else {
    const row = sheet.getLastRow() + 1;

    sheet.getRange(row, 1, 1, 3)
      .setRichTextValues([[
        SpreadsheetApp.newRichTextValue()
          .setText(id).build(),

        SpreadsheetApp.newRichTextValue()
          .setText(name).build(),

        SpreadsheetApp.newRichTextValue()
          .setText(school).build()
      ]]);

    sheet.getRange(row, 4, 1, 2)
      .setValues([[score, now]]);
  }
}

// ==================================================
// MILLOR PUNTUACIÓ DEL DIA
// ==================================================

function dailyDayKey(date) {
  return Utilities.formatDate(
    date,
    'Europe/Madrid',
    'yyyy-MM-dd'
  );
}

function updateDailyBest(candidate, now, settled = false) {
  const day = dailyDayKey(now);
  const properties = PropertiesService.getScriptProperties();

  if (!settled) settleDailyPrize(now);

  let best = null;

  try {
    best = JSON.parse(
      properties.getProperty(DAILY_BEST_KEY) || 'null'
    );
  } catch {}

  if (
    !best ||
    isSchoolBonus(best.name) ||
    best.day !== day ||
    !Number.isSafeInteger(Number(best.score)) ||
    Number(best.score) <= 0
  ) {
    best = null;
  }

  if (
    candidate &&
    candidate.name &&
    candidate.school &&
    !isSchoolBonus(candidate.name) &&
    Number.isSafeInteger(Number(candidate.score)) &&
    Number(candidate.score) > 0 &&
    dailyDayKey(new Date(candidate.registeredAt)) === day &&
    (!best || Number(candidate.score) > Number(best.score))
  ) {
    best = {
      day,
      name: String(candidate.name),
      school: String(candidate.school),
      grade: String(candidate.grade || ''),
      score: Number(candidate.score),
      registeredAt: candidate.registeredAt
    };

    properties.setProperty(
      DAILY_BEST_KEY,
      JSON.stringify(best)
    );
  }

  return best;
}

function formatDailyBest(best) {
  return best ? {
    ...best,
    rewardPoints: DAILY_PRIZE_POINTS,

    rewardActive: Boolean(
      PropertiesService.getScriptProperties()
        .getProperty('DAILY_PRIZE_BOOK')
    )
  } : null;
}

function readDailyBest(entries, now) {
  let best = updateDailyBest(null, now);
  const candidates = [];

  entries.forEach(entry => {
    if (isSchoolBonus(entry.name)) return;

    if (
      entry.updatedAt &&
      dailyDayKey(new Date(entry.updatedAt)) === dailyDayKey(now)
    ) {
      candidates.push({
        ...entry,
        registeredAt: entry.updatedAt
      });
    }

    if (
      entry.lastPlayedAt &&
      Number.isSafeInteger(entry.lastScore) &&
      entry.lastScore > 0 &&
      dailyDayKey(new Date(entry.lastPlayedAt)) === dailyDayKey(now)
    ) {
      candidates.push({
        ...entry,
        score: entry.lastScore,
        registeredAt: entry.lastPlayedAt
      });
    }
  });

  candidates.sort((a, b) =>
    b.score - a.score ||
    Date.parse(a.registeredAt) - Date.parse(b.registeredAt)
  );

  if (candidates.length) {
    best = updateDailyBest(candidates[0], now);
  }

  return formatDailyBest(best);
}

// ==================================================
// DIRECTORI D'ESCOLES
// ==================================================

function schoolRegistryKey(value) {
  return normalize(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('ca')
    .replace(/^escola\s*/u, '')
    .replace(/[^a-z0-9]/g, '');
}

function writeSchoolDirectoryRow(sheet, row, name, town, original) {
  sheet.getRange(row, 1, 1, 3).setRichTextValues([[
    SpreadsheetApp.newRichTextValue().setText(name).build(),
    SpreadsheetApp.newRichTextValue().setText(town).build(),
    SpreadsheetApp.newRichTextValue().setText(original).build()
  ]]);

  sheet.getRange(row, 4).setValue(new Date());
}

function getSchoolDirectorySheet(snapshot) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(SCHOOL_DIRECTORY_SHEET);

  if (!sheet) {
    sheet = book.insertSheet(SCHOOL_DIRECTORY_SHEET);
  }

  if (!sheet.getLastRow()) {
    sheet.appendRow([
      'Escola',
      'Població',
      'Nom original',
      'Actualització'
    ]);
  }

  const rows = sheet.getLastRow() < 2
    ? []
    : sheet.getRange(
        2, 1, sheet.getLastRow() - 1, 4
      ).getValues();

  if (snapshot) snapshot.rows = rows;
  INITIAL_SCHOOLS.forEach(([name, town]) => {
    if (!rows.some(row =>
      schoolRegistryKey(row[0]) === schoolRegistryKey(name) &&
      schoolRegistryKey(row[1]) === schoolRegistryKey(town)
    )) {
      if (snapshot) snapshot.rows = null;
      writeSchoolDirectoryRow(
        sheet,
        sheet.getLastRow() + 1,
        name,
        town,
        name
      );
    }
  });

  return sheet;
}

function readSchoolDirectory() {
  const snapshot = {};
  const sheet = getSchoolDirectorySheet(snapshot);
  const rows = snapshot.rows || sheet.getRange(2, 1, sheet.getLastRow()-1, 4).getValues();
  return rows
    .map(([name, town, original]) => ({
      name: normalize(name),
      town: normalize(town),
      original: normalize(original)
    }))
    .filter(item => item.name)
    .sort((a, b) =>
      a.name.localeCompare(b.name, 'ca') ||
      a.town.localeCompare(b.town, 'ca')
    );
}

function findDirectorySchool(name, town, schools) {
  const nameKey = schoolRegistryKey(name);
  const townKey = schoolRegistryKey(town);

  return schools.find(item =>
    (
      schoolRegistryKey(item.name) === nameKey ||
      schoolRegistryKey(item.original) === nameKey
    ) &&
    (!townKey || schoolRegistryKey(item.town) === townKey)
  );
}

function registerDirectorySchool(name, town) {
  const schools = readSchoolDirectory();
  const existing = findDirectorySchool(name, town, schools);

  if (existing) return existing;

  const canonical = name + ' · ' + town;
  const sheet = getSchoolDirectorySheet();

  writeSchoolDirectoryRow(
    sheet,
    sheet.getLastRow() + 1,
    canonical,
    town,
    name
  );

  return {
    name: canonical,
    town,
    original: name
  };
}

// ==================================================
// CARREGAR CLASSIFICACIONS
// ==================================================

// Instantània compartida. Si la memòria cau falla, es consulta el full.
function cachedBoard(key) {
  try {
    const cache = CacheService.getScriptCache();
    const meta = JSON.parse(cache.get(key) || 'null');
    if (!meta || Date.now() >= meta.until) return null;
    const parts = cache.getAll(meta.keys);
    if (!meta.keys.every(k => typeof parts[k] === 'string')) return null;
    return JSON.parse(meta.keys.map(k => parts[k]).join(''));
  } catch (_) { return null; }
}

function cacheBoard(key, board) {
  try {
    const cache = CacheService.getScriptCache();
    const prefix = Utilities.getUuid();
    const chunks = {};
    const raw = JSON.stringify(board);
    for (let i=0; i<raw.length;) {
      let end = Math.min(i+24000, raw.length);
      if (end < raw.length && /[\uD800-\uDBFF]/.test(raw[end-1])) end--;
      chunks[prefix+'-'+i] = raw.slice(i,end);
      i = end;
    }
    cache.putAll(chunks, 15);
    cache.put(key, JSON.stringify({keys:Object.keys(chunks), until:Date.now()+10000}), 10);
  } catch (_) {}
}

function doGet() {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const key = 'board-v2-' + dailyDayKey(new Date());
    const hit = cachedBoard(key);
    if (hit) return jsonResponse(hit);
    lock.waitLock(20000);
    locked = true;
    const now = new Date();
    const current = 'board-v2-' + dailyDayKey(now);
    const shared = cachedBoard(current);
    if (shared) return jsonResponse(shared);
    settleDailyPrize(now);
    settleWeeklyPrize(now);
    const entries = readEntries(getSheet());
    const board = {
      presenceVersion: 1, entries, schools: readSchoolDirectory(),
      dailyBest: readDailyBest(entries, now), weekly: readWeeklyRanking(now)
    };
    SpreadsheetApp.flush();
    cacheBoard(current, board);
    return jsonResponse(board);
  } catch (error) {
    console.error(error);

    return jsonResponse({
      ok: false,
      error: 'No s’ha pogut carregar la classificació.'
    });

  } finally {
    if (locked) lock.releaseLock();
  }
}

// ==================================================
// REGISTRAR PUNTUACIONS I ESCOLES
// ==================================================

const VERIFIED_PROTOCOL = 'piramides-proof-v1';
const VERIFIED_SESSION_SHEET = 'Sessions verificades';
const VERIFIED_PROOF_SHEET = 'Proves validades';
const VERIFIED_SUBMISSION_SHEET = 'Enviaments validats';
const VERIFIED_GIFT_SHEET = 'Regals verificats';
const VERIFIED_SESSION_HOURS = 24;
const VERIFIED_MAX_PROOFS = 50;
const VERIFIED_MAX_SESSION_PROOFS = 300;

function verifiedSheet(name, headers) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  if (!sheet.getLastRow()) sheet.appendRow(headers);
  else {
    const current = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
    if (headers.some((value, index) => current[index] !== value)) {
      throw new Error('Capçalera incorrecta al full ' + name);
    }
  }
  return sheet;
}

function verifiedSessions() {
  return verifiedSheet(VERIFIED_SESSION_SHEET, [
    'Session ID', 'Client nonce', 'Session token', 'Seed', 'Identitat',
    'Àlies', 'Escola', 'Municipi', 'Classe', 'Expira', 'Punts totals',
    'Últim índex', 'Ratxa neta'
  ]);
}

function verifiedProofs() {
  return verifiedSheet(VERIFIED_PROOF_SHEET, [
    'Session ID', 'Índex piràmide', 'Prova', 'Punts', 'Submission ID', 'Data'
  ]);
}

function verifiedSubmissions() {
  return verifiedSheet(VERIFIED_SUBMISSION_SHEET, [
    'Submission ID', 'Empremta', 'Session ID', 'Resposta', 'Data'
  ]);
}

function verifiedGifts() {
  return verifiedSheet(VERIFIED_GIFT_SHEET, [
    'Identitat', 'Claim ID', 'Àlies públic', 'Àlies', 'Escola',
    'Municipi', 'Classe', 'Punts', 'Data'
  ]);
}

function writeVerifiedTextRow(sheet, row, column, values) {
  sheet.getRange(row, column, 1, values.length).setRichTextValues([values.map(value =>
    SpreadsheetApp.newRichTextValue().setText(String(value)).build()
  )]);
}

function verifiedProfile(raw) {
  const profile = {
    name: normalize(raw && raw.name),
    school: normalize(raw && raw.school),
    schoolTown: normalize(raw && raw.schoolTown),
    grade: normalize(raw && raw.grade)
  };
  if (!profile.name || profile.name.length > 30 || !profile.school ||
      profile.school.length > 170 || profile.schoolTown.length > 80 ||
      !['5è', '6è'].includes(profile.grade) ||
      /^(?:DailyGold|WeeklyGold|Maduka1000|Advent26)-/i.test(profile.name)) {
    throw new Error('Dades incorrectes del jugador.');
  }
  const directory = findDirectorySchool(profile.school, profile.schoolTown, readSchoolDirectory());
  if (!directory) throw new Error('L’escola no està registrada.');
  profile.school = directory.name;
  profile.schoolTown = directory.town;
  return profile;
}

function verifiedProfileKey(profile) {
  return JSON.stringify([
    normalize(profile.name).toLocaleLowerCase('ca'),
    normalize(profile.school).toLocaleLowerCase('ca'),
    normalize(profile.grade).toLocaleLowerCase('ca')
  ]);
}

function verifiedTokenHash(token) {
  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8
  ).map(value => (value & 255).toString(16).padStart(2, '0')).join('');
}

function findVerifiedSession(sessionId) {
  const sheet = verifiedSessions();
  if (sheet.getLastRow() < 2) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 13).getValues();
  const index = rows.findIndex(row => String(row[0]) === sessionId);
  return index < 0 ? null : {sheet, row: index + 2, values: rows[index]};
}

function findVerifiedSubmission(submissionId) {
  const sheet = verifiedSubmissions();
  if (sheet.getLastRow() < 2) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  const index = rows.findIndex(row => String(row[0]) === submissionId);
  return index < 0 ? null : {sheet, row: index + 2, values: rows[index]};
}

function verifiedSeedRandom(seed, puzzleIndex) {
  let state = (Number(seed) ^ Math.imul(Number(puzzleIndex), 0x9e3779b9)) >>> 0;
  if (!state) state = 0x6d2b79f5;
  return function() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

function expectedVerifiedBase(seed, puzzleIndex, levelMode, special93) {
  if (special93) return [11, 11, 12, 13];
  const random = verifiedSeedRandom(seed, puzzleIndex);
  const base = Array.from({length: 4}, () => 1 + Math.floor(random() * 9));
  if (levelMode === 'decimal' || levelMode === 'decimal-mixed') {
    return base.map(value => value * 10 + 1 + Math.floor(random() * 9));
  }
  return base;
}

function normalizeVerifiedProof(raw) {
  const proof = {
    puzzleIndex: Number(raw && raw.puzzleIndex),
    baseValues: raw && raw.baseValues,
    levelMode: String(raw && raw.levelMode || ''),
    decimal: raw && raw.decimal,
    clues: raw && raw.clues,
    special93: raw && raw.special93,
    marquezMode: raw && raw.marquezMode,
    elapsedMs: Number(raw && raw.elapsedMs),
    timedBonusEligible: raw && raw.timedBonusEligible,
    hadError: raw && raw.hadError
  };
  const levels = ['base', 'mixed', 'decimal', 'decimal-mixed'];
  const baseClues = ['0:0', '0:1', '0:2', '0:3'];
  const mixedClues = [
    ['0:0', '0:3', '1:1', '1:2'],
    ['0:0', '0:3', '1:0', '1:1'],
    ['0:0', '0:1', '0:3', '1:2'],
    ['0:0', '0:2', '0:3', '2:0'],
    ['0:0', '0:1', '0:2', '3:0'],
    ['0:1', '0:2', '0:3', '3:0']
  ];
  if (!Number.isSafeInteger(proof.puzzleIndex) || proof.puzzleIndex < 1 ||
      proof.puzzleIndex > 10000 || !Array.isArray(proof.baseValues) ||
      proof.baseValues.length !== 4 ||
      !proof.baseValues.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 99) ||
      !levels.includes(proof.levelMode) || typeof proof.decimal !== 'boolean' ||
      typeof proof.special93 !== 'boolean' || typeof proof.marquezMode !== 'boolean' ||
      !Array.isArray(proof.clues) || proof.clues.length > 6 ||
      !proof.clues.every(value => typeof value === 'string' && /^[0-3]:[0-3]$/.test(value)) ||
      !Number.isSafeInteger(proof.elapsedMs) || proof.elapsedMs < 0 || proof.elapsedMs > 86400000 ||
      typeof proof.timedBonusEligible !== 'boolean' || typeof proof.hadError !== 'boolean' ||
      Object.prototype.hasOwnProperty.call(raw || {}, 'score') ||
      Object.prototype.hasOwnProperty.call(raw || {}, 'totalPoints')) {
    throw new Error('Prova de piràmide incorrecta.');
  }
  if (proof.special93) {
    if (!proof.marquezMode || proof.decimal ||
        proof.baseValues.join(',') !== '11,11,12,13' ||
        JSON.stringify([...proof.clues].sort()) !== JSON.stringify([...baseClues].sort())) {
      throw new Error('Prova del repte 93 incorrecta.');
    }
  } else {
    const decimalLevel = proof.levelMode === 'decimal' || proof.levelMode === 'decimal-mixed';
    const mixedLevel = proof.levelMode === 'mixed' || proof.levelMode === 'decimal-mixed';
    const sortedClues = [...proof.clues].sort();
    const validClues = mixedLevel
      ? mixedClues.some(set => JSON.stringify([...set].sort()) === JSON.stringify(sortedClues))
      : JSON.stringify([...baseClues].sort()) === JSON.stringify(sortedClues);
    if (proof.decimal !== decimalLevel || !validClues) {
      throw new Error('El nivell o les pistes no coincideixen amb la piràmide.');
    }
  }
  return {
    puzzleIndex: proof.puzzleIndex,
    baseValues: proof.baseValues,
    levelMode: proof.levelMode,
    decimal: proof.decimal,
    clues: [...new Set(proof.clues)].sort(),
    special93: proof.special93,
    marquezMode: proof.marquezMode,
    elapsedMs: proof.elapsedMs,
    timedBonusEligible: proof.timedBonusEligible,
    hadError: proof.hadError
  };
}

function verifiedProofPoints(proof, cleanStreak) {
  const multipliers = {base: 1, mixed: 1.25, decimal: 1.5, 'decimal-mixed': 2};
  const streak = proof.hadError ? 1 : Math.min(5, cleanStreak + 1);
  const timed = proof.timedBonusEligible ? 1.25 : 1;
  const ordinary = Math.max(1, Math.round(
    1000 / (1 + proof.elapsedMs / 30000) * multipliers[proof.levelMode] * timed * streak
  ));
  const specialBonus = proof.special93
    ? 1093 + Math.max(0, 93 - Math.floor(proof.elapsedMs / 1000)) * 10
    : 0;
  return {points: ordinary + specialBonus, streak: proof.hadError ? 0 : Math.min(5, cleanStreak + 1)};
}

function createVerifiedSession(data) {
  const sessionId = String(data.sessionId || '');
  const clientNonce = String(data.clientNonce || '');
  if (!/^[a-f0-9]{32}$/.test(sessionId) || !/^[a-f0-9]{64}$/.test(clientNonce)) {
    throw new Error('Identificador de sessió incorrecte.');
  }
  const profile = verifiedProfile(data.profile);
  const sheet = verifiedSessions();
  const existing = findVerifiedSession(sessionId);
  if (existing) {
    const row = existing.values;
    if (String(row[1]) !== clientNonce || String(row[4]) !== verifiedProfileKey(profile)) {
      throw new Error('La sessió ja està associada a un altre jugador.');
    }
    throw new Error('Aquesta sessió ja existeix; inicia una sessió nova.');
  }
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const seed = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) >>> 0;
  const expiresAt = new Date(Date.now() + VERIFIED_SESSION_HOURS * 3600000).toISOString();
  const row = sheet.getLastRow() + 1;
  writeVerifiedTextRow(sheet, row, 1, [
    sessionId, clientNonce, verifiedTokenHash(token), String(seed), verifiedProfileKey(profile),
    profile.name, profile.school, profile.schoolTown, profile.grade, expiresAt
  ]);
  sheet.getRange(row, 11, 1, 3).setValues([[0, 0, 0]]);
  return {
    ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL, sessionId,
    sessionToken:token, seed, expiresAt
  };
}

function requireVerifiedSession(data, allowExpired = false) {
  const sessionId = String(data.sessionId || '');
  const clientNonce = String(data.clientNonce || '');
  const session = findVerifiedSession(sessionId);
  if (!session || String(session.values[1]) !== clientNonce ||
      String(session.values[2]) !== verifiedTokenHash(String(data.sessionToken || '')) ||
      (!allowExpired && Date.parse(String(session.values[9])) <= Date.now())) {
    throw new Error('La sessió verificada no existeix o ha caducat.');
  }
  const profile = verifiedProfile(data.profile);
  if (String(session.values[4]) !== verifiedProfileKey(profile)) {
    throw new Error('El perfil no coincideix amb la sessió verificada.');
  }
  return {session, profile};
}

function verifiedRequestFingerprint(sessionId, profile, proofs) {
  const raw = JSON.stringify({sessionId, profile, proofs});
  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8
  ).map(value => (value & 255).toString(16).padStart(2, '0')).join('');
}

function findVerifiedPuzzle(sessionId, puzzleIndex) {
  const sheet = verifiedProofs();
  if (sheet.getLastRow() < 2) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
  const index = rows.findIndex(row => String(row[0]) === sessionId && Number(row[1]) === puzzleIndex);
  return index < 0 ? null : rows[index];
}

function readVerifiedProofRows(sessionId) {
  const sheet = verifiedProofs();
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues()
    .map((values, index) => ({row:index + 2, values}))
    .filter(item => String(item.values[0]) === sessionId)
    .sort((a, b) => Number(a.values[1]) - Number(b.values[1]));
}

function verifiedStreakBefore(rows, puzzleIndex) {
  let streak = 0;
  rows.filter(item => Number(item.values[1]) < puzzleIndex)
    .sort((a, b) => Number(a.values[1]) - Number(b.values[1]))
    .forEach(item => {
      const proof = JSON.parse(String(item.values[2]));
      streak = proof.hadError ? 0 : Math.min(5, streak + 1);
    });
  return streak;
}

function applyVerifiedLeaderboard(sessionId, profile, score, now) {
  const sheet = getSheet();
  const rows = sheet.getLastRow() < 2 ? [] :
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  const key = identity(profile.name, profile.school);
  const index = rows.findIndex(row => identity(row[0], row[1]) === key);
  saveSession(sessionId, profile.name, profile.school, score, now);
  const improved = index < 0 || score > Number(rows[index][2]);
  if (index < 0) {
    const row = rows.length + 2;
    writeVerifiedTextRow(sheet, row, 1, [profile.name, profile.school]);
    sheet.getRange(row, 3, 1, 6).setValues([[score, now, profile.grade, now, score, 0]]);
  } else {
    const previous = rows[index];
    const row = index + 2;
    if (improved) sheet.getRange(row, 3, 1, 2).setValues([[score, now]]);
    sheet.getRange(row, 5, 1, 2).setValues([[profile.grade, now]]);
    sheet.getRange(row, 7).setValue(score);
    if (previous[7] === '') sheet.getRange(row, 8).setValue(Number(previous[2]));
  }
  SpreadsheetApp.flush();
  const dailyBest = updateDailyBest({
    name:profile.name, school:profile.school, grade:profile.grade,
    score, registeredAt:now.toISOString()
  }, now, true);
  return {
    ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL,
    sessionTotalPoints:score, dailyBest:formatDailyBest(dailyBest)
  };
}

function submitVerifiedProofs(data) {
  if (data.protocolVersion !== VERIFIED_PROTOCOL ||
      !/^[a-f0-9]{32}$/.test(String(data.submissionId || '')) ||
      !Array.isArray(data.proofs) || !data.proofs.length ||
      data.proofs.length > VERIFIED_MAX_PROOFS ||
      Object.prototype.hasOwnProperty.call(data, 'score') ||
      Object.prototype.hasOwnProperty.call(data, 'totalPoints')) {
    throw new Error('Enviament de proves incorrecte.');
  }
  const {session, profile} = requireVerifiedSession(data, true);
  const normalizedProofs = data.proofs.map(normalizeVerifiedProof)
    .sort((a, b) => a.puzzleIndex - b.puzzleIndex);
  if (new Set(normalizedProofs.map(proof => proof.puzzleIndex)).size !== normalizedProofs.length) {
    throw new Error('L’enviament conté índexs de piràmide repetits.');
  }
  const fingerprint = verifiedRequestFingerprint(String(data.sessionId), profile, normalizedProofs);
  const previous = findVerifiedSubmission(String(data.submissionId));
  if (previous) {
    if (String(previous.values[1]) !== fingerprint || String(previous.values[2]) !== String(data.sessionId)) {
      throw new Error('L’identificador d’enviament ja s’ha utilitzat amb altres dades.');
    }
    return {...JSON.parse(String(previous.values[3])), duplicate:true, newDailyLeader:false};
  }
  if (Date.parse(String(session.values[9])) <= Date.now()) {
    throw new Error('La sessió ha caducat; només es permeten reintents idempotents.');
  }
  const seed = Number(session.values[3]);
  const existingProofRows = readVerifiedProofRows(String(data.sessionId));
  if (existingProofRows.length + normalizedProofs.filter(proof =>
      !existingProofRows.some(item => Number(item.values[1]) === proof.puzzleIndex)
    ).length > VERIFIED_MAX_SESSION_PROOFS) {
    throw new Error('La sessió ha arribat al límit de piràmides registrables.');
  }
  const knownIndexes = new Map(existingProofRows.map(item => [Number(item.values[1]), item.values]));
  const validations = normalizedProofs.map(proof => {
    const expected = expectedVerifiedBase(seed, proof.puzzleIndex, proof.levelMode, proof.special93);
    if (JSON.stringify(expected) !== JSON.stringify(proof.baseValues)) {
      throw new Error('La base no coincide amb el repte emès pel servidor.');
    }
    const previousProof = knownIndexes.get(proof.puzzleIndex);
    if (previousProof) {
      if (String(previousProof[4]) !== String(data.submissionId) ||
          String(previousProof[2]) !== JSON.stringify(proof)) {
        throw new Error('La prova de piràmide ja s’ha utilitzat.');
      }
      return {proof, existing:previousProof};
    }
    return {proof, existing:null};
  });
  const now = new Date();
  const proofSheet = verifiedProofs();
  const committedProofRows = [...existingProofRows];
  for (const item of validations) {
    const proof = item.proof;
    let existing = item.existing;
    let committedRow = committedProofRows.find(row => Number(row.values[1]) === proof.puzzleIndex);
    if (!existing) {
      const calculated = verifiedProofPoints(proof, verifiedStreakBefore(committedProofRows, proof.puzzleIndex));
      const row = proofSheet.getLastRow() + 1;
      writeVerifiedTextRow(proofSheet, row, 1, [
        String(data.sessionId), String(proof.puzzleIndex),
        JSON.stringify(proof), String(calculated.points),
        String(data.submissionId), now.toISOString()
      ]);
      committedRow = {row, values:[
        String(data.sessionId), proof.puzzleIndex, JSON.stringify(proof),
        calculated.points, String(data.submissionId), now.toISOString()
      ]};
      committedProofRows.push(committedRow);
    } else if (!Number(existing[3])) {
      const calculated = verifiedProofPoints(proof, verifiedStreakBefore(committedProofRows, proof.puzzleIndex));
      proofSheet.getRange(committedRow.row, 4).setValue(calculated.points);
      committedRow.values[3] = calculated.points;
    }
  }
  committedProofRows.sort((a, b) => Number(a.values[1]) - Number(b.values[1]));
  let cleanStreak = 0;
  for (const item of committedProofRows) {
    const row = item.values;
    const proof = JSON.parse(String(row[2]));
    cleanStreak = proof.hadError ? 0 : Math.min(5, cleanStreak + 1);
  }
  const acceptedPoints = validations.reduce((sum, item) => {
    const committed = committedProofRows.find(row => Number(row.values[1]) === item.proof.puzzleIndex);
    return sum + Number(committed && committed.values[3] || 0);
  }, 0);
  const sessionRow = session.row;
  const total = committedProofRows.reduce((sum, row) => sum + Number(row.values[3] || 0), 0);
  session.sheet.getRange(sessionRow, 11, 1, 3).setValues([[
    total, Math.max(...committedProofRows.map(row => Number(row.values[1]))), cleanStreak
  ]]);
  const result = applyVerifiedLeaderboard(String(data.sessionId), profile, total, now);
  result.submissionId = String(data.submissionId);
  result.acceptedPoints = acceptedPoints;
  result.newDailyLeader = Boolean(result.dailyBest && result.dailyBest.name === profile.name &&
    result.dailyBest.school === profile.school && result.dailyBest.score === total);
  const submissionSheet = verifiedSubmissions();
  const submissionRow = submissionSheet.getLastRow() + 1;
  writeVerifiedTextRow(submissionSheet, submissionRow, 1, [
    String(data.submissionId), fingerprint, String(data.sessionId),
    JSON.stringify(result), now.toISOString()
  ]);
  SpreadsheetApp.flush();
  return result;
}

function verifiedStatus(data) {
  const {session} = requireVerifiedSession(data, true);
  const sessionId = String(data.sessionId);
  const submissions = [];
  const sheet = verifiedSubmissions();
  const completedSubmissionIds = new Set();
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues()
      .filter(row => String(row[2]) === sessionId)
      .forEach(row => {
        const response = JSON.parse(String(row[3]));
        submissions.push(response);
        completedSubmissionIds.add(String(row[0]));
      });
  }
  const acceptedPuzzleIndexes = [];
  const proofs = verifiedProofs();
  if (proofs.getLastRow() > 1) {
    proofs.getRange(2, 1, proofs.getLastRow() - 1, 6).getValues()
      .filter(row => String(row[0]) === sessionId && completedSubmissionIds.has(String(row[4])))
      .forEach(row => acceptedPuzzleIndexes.push(Number(row[1])));
  }
  return {
    ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL,
    sessionId, sessionTotalPoints:Number(session.values[10]) || 0,
    acceptedPuzzleIndexes, submissions
  };
}

function giftStatus(profile) {
  const key = verifiedProfileKey(profile);
  const sheet = verifiedGifts();
  if (sheet.getLastRow() < 2) return {claimed:false};
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
  const row = rows.find(value => String(value[0]) === key);
  if (row) ensureGiftRankingRow(row);
  return row ? {
    claimed:true, alreadyClaimed:true, claimId:String(row[1]),
    school:String(row[4]), awardedPoints:Number(row[7])
  } : {claimed:false};
}

function ensureGiftRankingRow(gift) {
  const sheet = getSheet();
  const publicName = String(gift[2]);
  const school = String(gift[4]);
  const exists = sheet.getLastRow() > 1 &&
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues()
      .some(row => row[0] === publicName);
  if (exists) return;
  const row = sheet.getLastRow() + 1;
  writeVerifiedTextRow(sheet, row, 1, [publicName, school]);
  sheet.getRange(row, 3, 1, 6).setValues([[
    Number(gift[7]), gift[8], String(gift[6]), '', '', ''
  ]]);
}

function claimVerifiedGift(data, profile) {
  const claimId = String(data.claimId || '');
  if (!/^[a-f0-9]{32}$/.test(claimId)) throw new Error('Identificador del regal incorrecte.');
  const key = verifiedProfileKey(profile);
  const sheet = verifiedGifts();
  const rows = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
  const byClaim = rows.find(row => String(row[1]) === claimId);
  if (byClaim) {
    if (String(byClaim[0]) !== key) throw new Error('L’identificador del regal pertany a un altre jugador.');
    ensureGiftRankingRow(byClaim);
    return {claimed:true, claimId, school:String(byClaim[4]), awardedPoints:Number(byClaim[7])};
  }
  const existing = rows.find(row => String(row[0]) === key);
  if (existing) {
    ensureGiftRankingRow(existing);
    return {
      claimed:true, alreadyClaimed:true, claimId:String(existing[1]),
      school:String(existing[4]), awardedPoints:Number(existing[7])
    };
  }
  const publicId = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  const publicName = 'Maduka1000-' + publicId;
  const now = new Date();
  const row = sheet.getLastRow() + 1;
  writeVerifiedTextRow(sheet, row, 1, [
    key, claimId, publicName, profile.name, profile.school,
    profile.schoolTown, profile.grade
  ]);
  sheet.getRange(row, 8, 1, 2).setValues([[10000, now]]);
  ensureGiftRankingRow([
    key, claimId, publicName, profile.name, profile.school,
    profile.schoolTown, profile.grade, 10000, now
  ]);
  SpreadsheetApp.flush();
  return {claimed:true, claimId, school:profile.school, awardedPoints:10000};
}

function handleVerifiedPost(data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (data.protocolVersion !== VERIFIED_PROTOCOL ||
        Object.prototype.hasOwnProperty.call(data, 'score') ||
        Object.prototype.hasOwnProperty.call(data, 'totalPoints')) {
      throw new Error('Versió de protocol incorrecta o puntuació del client rebutjada.');
    }
    if (data.action === 'beginVerifiedGame') return jsonResponse(createVerifiedSession(data));
    if (data.action === 'submitPyramidProofs') return jsonResponse(submitVerifiedProofs(data));
    if (data.action === 'getVerifiedStatus') return jsonResponse(verifiedStatus(data));
    if (data.action === 'getGiftStatus') {
      const {profile} = requireVerifiedSession(data);
      return jsonResponse({
        ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL,
        ...giftStatus(profile)
      });
    }
    if (data.action === 'claimMilestoneGift') {
      const {profile} = requireVerifiedSession(data);
      const result = claimVerifiedGift(data, profile);
      return jsonResponse({
        ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL,
        ...result
      });
    }
    return jsonResponse({ok:false, protocolVersion:VERIFIED_PROTOCOL, error:'Acció de validació desconeguda.'});
  } catch (error) {
    console.error(error);
    return jsonResponse({
      ok:false, protocolVersion:VERIFIED_PROTOCOL,
      error:error && error.message ? error.message : 'No s’ha pogut validar la petició.'
    });
  } finally {
    lock.releaseLock();
  }
}

function doPost(event) {
  const lock = LockService.getScriptLock();
  let locked = false;

  try {
    const data = JSON.parse(event.postData.contents);
    if (data.action === "presence") return madukaPresence(data);
    if ([
      'beginVerifiedGame', 'submitPyramidProofs', 'getVerifiedStatus',
      'claimMilestoneGift', 'getGiftStatus'
    ].includes(data.action)) return handleVerifiedPost(data);

    if (data.action === 'registerSchool') {
      const schoolName = normalize(data.school);
      const town = normalize(data.schoolTown);

      if (
        !schoolName ||
        schoolName.length > 80 ||
        !town ||
        town.length > 80
      ) {
        return jsonResponse({
          ok: false,
          error: 'Cal indicar el nom i la localitat de l’escola.'
        });
      }

      lock.waitLock(20000);
      locked = true;

      const registeredSchool = registerDirectorySchool(
        schoolName,
        town
      );

      SpreadsheetApp.flush();

      if (data.compact === true) {
        return jsonResponse({
          ok: true,
          compact: true,
          registeredSchool
        });
      }

      const now = new Date();

      settleDailyPrize(now);
      settleWeeklyPrize(now);

      const entries = readEntries(getSheet());

      SpreadsheetApp.flush();

      return jsonResponse({
        ok: true,
        registeredSchool,
        schools: readSchoolDirectory(),
        entries,
        dailyBest: readDailyBest(entries, now),
        weekly: readWeeklyRanking(now)
      });
    }

    return jsonResponse({
      ok:false,
      error:'Cal una sessió verificada; no s’accepten puntuacions enviades pel navegador.'
    });

  } catch (error) {

    console.error(error);
    if (locked) { try { SpreadsheetApp.flush(); } catch (_) {} }

    return jsonResponse({
      ok: false,
      error: 'No s’ha pogut registrar la puntuació. Torna-ho a provar.'
    });

  } finally {
    if (locked) lock.releaseLock();
  }
}

// ==================================================
// IDENTIFICAR PREMIS ESCOLARS
// ==================================================

function isSchoolBonus(name) {
  return /^(?:(?:Advent26|Maduka1000)-[a-f0-9]{16}|DailyGold-\d{4}-\d{2}-\d{2}|WeeklyGold-\d{4}-\d{2}-\d{2}-[123])$/i
    .test(String(name || ''));
}

// ==================================================
// INSTAL·LAR EL PREMI DIARI AUTOMÀTIC
// ==================================================

function installDailyPrize() {
  const lock = LockService.getScriptLock();

  lock.waitLock(20000);

  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();

    if (!book) {
      throw new Error(
        'Obre Apps Script des del full de classificació.'
      );
    }

    const props = PropertiesService.getScriptProperties();

    props.setProperty('DAILY_PRIZE_BOOK', book.getId());

    if (!props.getProperty('DAILY_PRIZE_START')) {
      props.setProperty(
        'DAILY_PRIZE_START',
        dailyDayKey(new Date())
      );
    }

    ScriptApp.getProjectTriggers()
      .filter(t => t.getHandlerFunction() === 'runDailyPrize')
      .forEach(t => ScriptApp.deleteTrigger(t));

    ScriptApp.newTrigger('runDailyPrize')
      .timeBased()
      .everyMinutes(5)
      .create();

    readDailyBest(readEntries(getSheet()), new Date());

  } finally {
    lock.releaseLock();
  }
}

function runDailyPrize() {
  const lock = LockService.getScriptLock();

  lock.waitLock(20000);

  try {
    settleDailyPrize(new Date());
    settleWeeklyPrize(new Date());

  } finally {
    lock.releaseLock();
  }
}

// ==================================================
// ASSIGNAR ELS 50.000 PUNTS DEL PREMI DIARI
// ==================================================

function settleDailyPrize(now) {
  const props = PropertiesService.getScriptProperties();
  const bookId = props.getProperty('DAILY_PRIZE_BOOK');

  if (!bookId) return;

  const best = JSON.parse(
    props.getProperty(DAILY_BEST_KEY) || 'null'
  );

  if (!best || best.day >= dailyDayKey(now)) return;

  if (
    best.day < props.getProperty('DAILY_PRIZE_START') ||
    isSchoolBonus(best.name)
  ) {
    props.deleteProperty(DAILY_BEST_KEY);
    return;
  }

  const book = SpreadsheetApp.openById(bookId);
  const sheet = book.getSheetByName(SHEET_NAME);

  const token = 'DailyGold-' + best.day;

  const existing = sheet.getLastRow() > 1 &&
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
      .getValues()
      .some(r => r[0] === token);

  if (!existing) {
    const row = sheet.getLastRow() + 1;

    sheet.getRange(row, 1, 1, 7).setValues([[
      token,
      best.school,
      DAILY_PRIZE_POINTS,
      now,
      '',
      '',
      ''
    ]]);

    SpreadsheetApp.flush();
  }

  let history = book.getSheetByName('Premis diaris');

  if (!history) {
    history = book.insertSheet('Premis diaris');
  }

  if (!history.getLastRow()) {
    history.appendRow([
      'Dia',
      'Àlies guanyador',
      'Escola',
      'Puntuació',
      'Premi',
      'Data assignació'
    ]);
  }

  const days = history.getLastRow() > 1
    ? history.getRange(
        2, 1, history.getLastRow() - 1, 1
      ).getDisplayValues()
    : [];

  if (!days.some(r => r[0] === best.day)) {
    const row = history.getLastRow() + 1;

    history.getRange(row, 1, 1, 3)
      .setNumberFormat('@');

    history.getRange(row, 1, 1, 6).setValues([[
      best.day,
      best.name,
      best.school,
      best.score,
      DAILY_PRIZE_POINTS,
      now
    ]]);

    SpreadsheetApp.flush();
  }

  props.deleteProperty(DAILY_BEST_KEY);
}

// ==================================================
// PODI SETMANAL MADUKA
// ==================================================

function weekKey(date) {
  const d = new Date(
    dailyDayKey(date) + 'T12:00:00Z'
  );

  d.setUTCDate(
    d.getUTCDate() - (d.getUTCDay() + 6) % 7
  );

  return d.toISOString().slice(0, 10);
}

function nextWeek(key) {
  const d = new Date(key + 'T12:00:00Z');

  d.setUTCDate(d.getUTCDate() + 7);

  return d.toISOString().slice(0, 10);
}

// ==================================================
// CALCULAR PUNTUACIONS SETMANALS
// ==================================================

function weeklyRows(book, key) {
  const sheet = book.getSheetByName('Partides acumulades');

  const totals = new Map();

  if (!sheet || sheet.getLastRow() < 2) {
    return [];
  }

  const rows = sheet.getRange(
    2,
    1,
    sheet.getLastRow() - 1,
    5
  ).getValues();

  for (const [id, name, school, raw, date] of rows) {

    const score = Number(raw);

    if (
      !id ||
      !name ||
      !school ||
      isSchoolBonus(name) ||
      !isoDate(date) ||
      weekKey(new Date(date)) !== key ||
      !Number.isSafeInteger(score) ||
      score <= 0
    ) {
      continue;
    }

    const k = identity(name, school);

    const entry = totals.get(k) || {
      name: String(name),
      school: String(school),
      score: 0
    };

    entry.score += score;

    totals.set(k, entry);
  }

  return [...totals.values()].sort((a, b) =>
    b.score - a.score ||
    a.name.localeCompare(b.name, 'ca') ||
    a.school.localeCompare(b.school, 'ca')
  );
}

// ==================================================
// CARREGAR EL PODI SETMANAL
// ==================================================

function readWeeklyRanking(now) {

  const week = weekKey(now);

  const book = SpreadsheetApp.getActiveSpreadsheet();

  const ranking = week >= WEEKLY_START
    ? weeklyRows(book, week)
    : [];

  return {

    week,

    endExclusive: nextWeek(week),

    rewardActive: Boolean(
      PropertiesService.getScriptProperties()
        .getProperty('WEEKLY_BOOK')
    ),

    top: ranking.slice(0, 3).map((entry, index) => ({
      ...entry,
      rank: index + 1,
      rewardPoints: WEEKLY_REWARDS[index]
    }))
  };
}

// ==================================================
// INSTAL·LAR EL PREMI SETMANAL AUTOMÀTIC
// ==================================================

function installWeeklyPrize() {

  const lock = LockService.getScriptLock();

  lock.waitLock(20000);

  try {

    const book = SpreadsheetApp.getActiveSpreadsheet();

    if (!book) {
      throw new Error(
        'Obre Apps Script des del full de classificació.'
      );
    }

    const props = PropertiesService.getScriptProperties();

    props.setProperty(
      'WEEKLY_BOOK',
      book.getId()
    );

    if (!props.getProperty('WEEKLY_NEXT')) {

      props.setProperty(
        'WEEKLY_NEXT',
        WEEKLY_START
      );
    }

    ScriptApp.getProjectTriggers()
      .filter(t =>
        t.getHandlerFunction() === 'runWeeklyPrize'
      )
      .forEach(t =>
        ScriptApp.deleteTrigger(t)
      );

    ScriptApp.newTrigger('runWeeklyPrize')
      .timeBased()
      .everyMinutes(5)
      .create();

    settleWeeklyPrize(new Date());

  } finally {

    lock.releaseLock();
  }
}

// ==================================================
// EXECUTAR COMPROVACIÓ AUTOMÀTICA
// ==================================================

function runWeeklyPrize() {

  const lock = LockService.getScriptLock();

  lock.waitLock(20000);

  try {

    settleWeeklyPrize(new Date());

  } finally {

    lock.releaseLock();
  }
}

// ==================================================
// ASSIGNAR ELS PREMIS DEL PODI SETMANAL
// ==================================================

function settleWeeklyPrize(now) {

  const props = PropertiesService.getScriptProperties();

  const id = props.getProperty('WEEKLY_BOOK');

  if (!id) return;

  let key = props.getProperty('WEEKLY_NEXT') || WEEKLY_START;

  if (key >= weekKey(now)) return;

  const book = SpreadsheetApp.openById(id);

  const ranking = book.getSheetByName(SHEET_NAME);

  let history = book.getSheetByName('Premis setmanals');

  if (!history) {

    history = book.insertSheet('Premis setmanals');
  }

  if (!history.getLastRow()) {

    history.appendRow([
      'ID premi',
      'Setmana',
      'Posició',
      'Àlies',
      'Escola',
      'Puntuació',
      'Premi',
      'Data assignació'
    ]);
  }

  while (key < weekKey(now)) {

    const winners = weeklyRows(book, key).slice(0, 3);

    for (let i = 0; i < winners.length; i++) {

      const entry = winners[i];

      const token =
        'WeeklyGold-' + key + '-' + (i + 1);

      const existing = ranking.getLastRow() > 1 &&
        ranking.getRange(
          2,
          1,
          ranking.getLastRow() - 1,
          1
        )
        .getValues()
        .some(row => row[0] === token);

      // AFEGIR ELS PUNTS A L'ESCOLA GUANYADORA

      if (!existing) {

        ranking.appendRow([
          token,
          entry.school,
          WEEKLY_REWARDS[i],
          now,
          '',
          '',
          '',
          ''
        ]);

        SpreadsheetApp.flush();
      }

      // COMPROVAR SI EL PREMI JA ÉS A L'HISTORIAL

      const logged = history.getLastRow() > 1 &&
        history.getRange(
          2,
          1,
          history.getLastRow() - 1,
          1
        )
        .getValues()
        .some(row => row[0] === token);

      // GUARDAR EL GUANYADOR I EL PREMI

      if (!logged) {

        const row = history.getLastRow() + 1;

        history.getRange(row, 1, 1, 2)
          .setNumberFormat('@');

        history.getRange(row, 1, 1, 8)
          .setValues([[
            token,
            key,
            i + 1,
            entry.name,
            entry.school,
            entry.score,
            WEEKLY_REWARDS[i],
            now
          ]]);

        SpreadsheetApp.flush();
      }
    }

    // AVANÇAR A LA SETMANA SEGÜENT

    key = nextWeek(key);

    props.setProperty(
      'WEEKLY_NEXT',
      key
    );
  }
}

function madukaPresence(data) {
  const cache = CacheService.getScriptCache();
  const keys = Array.from({length:16}, (_,i) => 'online-v2-' + i);
  const now = Date.now();
  if (/^[0-9a-f]{64}$/.test(data.id || '')) {
    const key = keys[parseInt(data.id[0],16)];
    const lock = LockService.getUserLock();
    if (lock.tryLock(1500)) {
      try {
        const group = JSON.parse(cache.get(key) || '{}');
        for (const id in group) if (group[id].until <= now) delete group[id];
        if (data.leave) delete group[data.id];
        else if (Object.keys(group).length < 300) group[data.id] = {
          until: now + 150000,
          avatar: Number.isInteger(data.avatar) && data.avatar >= 0 && data.avatar < 24 ? data.avatar : null,
          alias: typeof data.alias === 'string' && !/@|https?:|\d{7,}/i.test(data.alias) ? data.alias.trim().slice(0,40) : ''
        };
        cache.put(key, JSON.stringify(group), 160);
      } finally { lock.releaseLock(); }
    }
  }
  const online = {}, aliases = {}, avatars = {};
  for (const value of Object.values(cache.getAll(keys))) {
    for (const [id,{until,alias,avatar}] of Object.entries(JSON.parse(value))) {
      if (until > now) { online[id] = until - now; if (alias) aliases[id] = alias; if (Number.isInteger(avatar)) avatars[id] = avatar; }
    }
  }
  return jsonResponse({online,aliases,avatars});
}