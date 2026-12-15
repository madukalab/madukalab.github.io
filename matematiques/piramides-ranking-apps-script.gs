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

const VERIFIED_PROTOCOL = 'piramides-challenge-v2';
const VERIFIED_SESSION_SHEET = 'Sessions verificades';
const VERIFIED_PROOF_SHEET = 'Proves validades';
const VERIFIED_SUBMISSION_SHEET = 'Enviaments validats';
const VERIFIED_GIFT_SHEET = 'Regals verificats';
const VERIFIED_CHALLENGE_SHEET = 'Reptes emesos';
const VERIFIED_SESSION_HOURS = 24;
const VERIFIED_MAX_SESSION_PROOFS = 300;
const VERIFIED_MAX_SESSIONS_PER_PROFILE = 10;
const VERIFIED_CHALLENGE_MIN_MS = 5000;
const VERIFIED_CHALLENGE_TTL_MS = 15 * 60 * 1000;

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

function verifiedChallenges() {
  return verifiedSheet(VERIFIED_CHALLENGE_SHEET, [
    'Challenge ID', 'Session ID', 'Request ID', 'Índex piràmide',
    'Dades del repte', 'Emès', 'Expira', 'Estat', 'Submission ID',
    'Temps servidor (ms)', 'Punts', 'Resposta'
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

function expectedVerifiedSolution(challenge) {
  const rows = [challenge.baseValues];
  while (rows[rows.length - 1].length > 1) {
    const row = rows[rows.length - 1];
    rows.push(row.slice(1).map((value, index) => value + row[index]));
  }
  return rows.flat();
}

function verifiedSolutionMatches(challenge, solution) {
  const expected = expectedVerifiedSolution(challenge);
  return Array.isArray(solution) && solution.length === expected.length &&
    solution.every((value, index) => Number.isSafeInteger(value) && value === expected[index]);
}

function verifiedChallengeClues(levelMode, puzzleIndex) {
  const baseClues = ['0:0', '0:1', '0:2', '0:3'];
  const mixedClues = [
    ['0:0', '0:3', '1:1', '1:2'],
    ['0:0', '0:3', '1:0', '1:1'],
    ['0:0', '0:1', '0:3', '1:2'],
    ['0:0', '0:2', '0:3', '2:0'],
    ['0:0', '0:1', '0:2', '3:0'],
    ['0:1', '0:2', '0:3', '3:0']
  ];
  return levelMode === 'mixed' || levelMode === 'decimal-mixed'
    ? mixedClues[(puzzleIndex - 1) % mixedClues.length]
    : baseClues;
}

function normalizeVerifiedChallengeCompletion(data) {
  const forbidden = [
    'score', 'totalPoints', 'elapsedMs', 'duration', 'startedAt', 'completedAt',
    'hadError', 'timedBonusEligible', 'bonus', 'special93', 'baseValues', 'proofs',
    'seed', 'answers', 'levelMode', 'timedMode', 'marquezMode', 'puzzleIndex'
  ];
  const levels = ['base', 'mixed', 'decimal', 'decimal-mixed'];
  if (data.protocolVersion !== VERIFIED_PROTOCOL ||
      data.action !== 'completePuzzleChallenge' ||
      !/^[a-f0-9]{32}$/.test(String(data.submissionId || '')) ||
      !/^[a-f0-9]{32}$/.test(String(data.challengeId || '')) ||
      !Array.isArray(data.solution) || data.solution.length !== 10 ||
      !data.solution.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 100000) ||
      !levels.includes(data.nextLevelMode) ||
      typeof data.nextTimedMode !== 'boolean' ||
      typeof data.nextMarquezMode !== 'boolean' ||
      forbidden.some(key => Object.prototype.hasOwnProperty.call(data, key))) {
    throw new Error('Enviament de compleció incorrecte; no s’accepten temps ni bonus del client.');
  }
  return {
    submissionId:String(data.submissionId),
    challengeId:String(data.challengeId),
    solution:data.solution.slice(),
    nextLevelMode:data.nextLevelMode,
    nextTimedMode:data.nextTimedMode,
    nextMarquezMode:data.nextMarquezMode
  };
}

function verifiedChallengeElapsedMs(issuedAt, completedAt = Date.now()) {
  const started = Date.parse(String(issuedAt));
  const finished = completedAt instanceof Date ? completedAt.getTime() : Number(completedAt);
  const elapsed = finished - started;
  if (!Number.isFinite(started) || !Number.isFinite(finished) ||
      elapsed < VERIFIED_CHALLENGE_MIN_MS || elapsed > VERIFIED_CHALLENGE_TTL_MS) {
    throw new Error('El repte s’ha completat fora del temps permès.');
  }
  return Math.floor(elapsed);
}

function verifiedChallengePoints(challenge, elapsedMs) {
  const multipliers = {base: 1, mixed: 1.25, decimal: 1.5, 'decimal-mixed': 2};
  if (!challenge || !Object.prototype.hasOwnProperty.call(multipliers, challenge.levelMode) ||
      !Number.isSafeInteger(elapsedMs) || elapsedMs < VERIFIED_CHALLENGE_MIN_MS ||
      elapsedMs > VERIFIED_CHALLENGE_TTL_MS) {
    throw new Error('Dades de puntuació del repte incorrectes.');
  }
  const timed = challenge.timedMode && elapsedMs <= 30000 ? 1.25 : 1;
  const ordinary = Math.max(1, Math.round(
    1000 / (1 + elapsedMs / 30000) * multipliers[challenge.levelMode] * timed
  ));
  const specialBonus = challenge.special93
    ? 1093 + Math.max(0, 93 - Math.floor(elapsedMs / 1000)) * 10
    : 0;
  return ordinary + specialBonus;
}

function verifiedBeginResponse(sessionId, sessionToken, expiresAt, challenge) {
  return {
    ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL, sessionId,
    sessionToken, expiresAt, challenge
  };
}

function findVerifiedChallenge(challengeId) {
  const sheet = verifiedChallenges();
  if (sheet.getLastRow() < 2) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 12).getValues();
  const index = rows.findIndex(row => String(row[0]) === challengeId);
  return index < 0 ? null : {sheet, row:index + 2, values:rows[index]};
}

function readVerifiedChallengeRows(sessionId) {
  const sheet = verifiedChallenges();
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 12).getValues()
    .map((values, index) => ({sheet, row:index + 2, values}))
    .filter(item => String(item.values[1]) === sessionId);
}

function activeVerifiedChallenge(sessionId, now = Date.now()) {
  const rows = readVerifiedChallengeRows(sessionId)
    .filter(item => String(item.values[7]) === 'issued')
    .sort((a, b) => Date.parse(String(b.values[5])) - Date.parse(String(a.values[5])));
  const active = rows[0];
  if (!active) return null;
  if (Date.parse(String(active.values[6])) <= now) {
    active.values[7] = 'expired';
    active.sheet.getRange(active.row, 8).setValue('expired');
    return null;
  }
  return JSON.parse(String(active.values[4]));
}

function createVerifiedChallenge(session, profile, options, requestId) {
  const levels = ['base', 'mixed', 'decimal', 'decimal-mixed'];
  if (!/^[a-f0-9]{32}$/.test(String(requestId || '')) ||
      !levels.includes(options.levelMode) ||
      typeof options.timedMode !== 'boolean' ||
      typeof options.marquezMode !== 'boolean') {
    throw new Error('Opcions de repte incorrectes.');
  }
  const sessionId = String(session.values[0]);
  const rows = readVerifiedChallengeRows(sessionId);
  const existingRequest = rows.find(item => String(item.values[2]) === requestId);
  if (existingRequest) {
    const stored = JSON.parse(String(existingRequest.values[4]));
    if (stored.levelMode !== options.levelMode ||
        stored.timedMode !== options.timedMode ||
        stored.marquezMode !== options.marquezMode) {
      throw new Error('L’identificador del repte ja s’ha utilitzat.');
    }
    if (String(existingRequest.values[7]) !== 'issued' ||
        Date.parse(String(existingRequest.values[6])) <= Date.now()) {
      throw new Error('El repte anterior ha caducat; inicia una partida nova.');
    }
    return stored;
  }
  const active = activeVerifiedChallenge(sessionId);
  if (active) return active;
  if (rows.length >= VERIFIED_MAX_SESSION_PROOFS) {
    throw new Error('La sessió ha arribat al límit de reptes.');
  }
  const now = new Date();
  const lastIssued = rows.reduce((latest, item) =>
    Math.max(latest, Date.parse(String(item.values[5])) || 0), 0);
  if (lastIssued && now.getTime() - lastIssued < VERIFIED_CHALLENGE_MIN_MS) {
    throw new Error('Cal esperar abans de generar un altre repte.');
  }
  const puzzleIndex = rows.length + 1;
  const special93 = options.marquezMode && puzzleIndex % 20 === 0;
  const seed = Number(session.values[3]);
  const baseValues = expectedVerifiedBase(seed, puzzleIndex, options.levelMode, special93);
  const challengeId = Utilities.getUuid().replace(/-/g, '');
  const expiresAt = new Date(now.getTime() + VERIFIED_CHALLENGE_TTL_MS).toISOString();
  const challenge = {
    challengeId, puzzleIndex, baseValues,
    levelMode:options.levelMode,
    decimal:options.levelMode === 'decimal' || options.levelMode === 'decimal-mixed',
    clues:verifiedChallengeClues(options.levelMode, puzzleIndex),
    special93, marquezMode:options.marquezMode, timedMode:options.timedMode,
    expiresAt
  };
  const sheet = verifiedChallenges();
  const row = sheet.getLastRow() + 1;
  writeVerifiedTextRow(sheet, row, 1, [
    challengeId, sessionId, requestId, String(puzzleIndex), JSON.stringify(challenge),
    now.toISOString(), expiresAt, 'issued', '', '', '', ''
  ]);
  return challenge;
}

function createVerifiedSession(data) {
  const sessionId = String(data.sessionId || '');
  const clientNonce = String(data.clientNonce || '');
  const initialOptions = normalizeVerifiedChallengeOptions(data);
  if (!/^[a-f0-9]{32}$/.test(sessionId) ||
      !/^[a-f0-9]{64}$/.test(clientNonce) ||
      !/^[a-f0-9]{32}$/.test(String(data.challengeRequestId || ''))) {
    throw new Error('Identificador de sessió incorrecte.');
  }
  const profile = verifiedProfile(data.profile);
  const identityKey = verifiedProfileKey(profile);
  const sheet = verifiedSessions();
  const existing = findVerifiedSession(sessionId);
  if (existing) {
    const row = existing.values;
    if (String(row[1]) !== clientNonce || String(row[4]) !== verifiedProfileKey(profile)) {
      throw new Error('La sessió ja està associada a un altre jugador.');
    }
    throw new Error('Aquesta sessió ja existeix; inicia una sessió nova.');
  }
  const nowMs = Date.now();
  if (sheet.getLastRow() > 1) {
    const sessions = sheet.getRange(2, 1, sheet.getLastRow() - 1, 13).getValues();
    const recent = sessions.filter(row =>
      String(row[4]) === identityKey &&
      Date.parse(String(row[9])) - VERIFIED_SESSION_HOURS * 3600000 > nowMs - 86400000
    ).length;
    if (recent >= VERIFIED_MAX_SESSIONS_PER_PROFILE) {
      throw new Error('S’ha arribat al límit de sessions verificades d’aquest jugador.');
    }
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
  const session = findVerifiedSession(sessionId);
  const challenge = createVerifiedChallenge(
    session, profile, initialOptions, String(data.challengeRequestId)
  );
  return verifiedBeginResponse(sessionId, token, expiresAt, challenge);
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

function issueVerifiedChallenge(data) {
  if (data.protocolVersion !== VERIFIED_PROTOCOL ||
      data.action !== 'issuePuzzleChallenge' ||
      !/^[a-f0-9]{32}$/.test(String(data.requestId || '')) ||
      ['score', 'totalPoints', 'elapsedMs', 'duration', 'hadError',
        'timedBonusEligible', 'bonus', 'special93', 'baseValues', 'proofs', 'seed']
        .some(key => Object.prototype.hasOwnProperty.call(data, key))) {
    throw new Error('Sol·licitud de repte incorrecta.');
  }
  const {session, profile} = requireVerifiedSession(data);
  const options = normalizeVerifiedChallengeOptions(data);
  const challenge = createVerifiedChallenge(
    session, profile, options, String(data.requestId)
  );
  return {
    ok:true, compact:true, protocolVersion:VERIFIED_PROTOCOL,
    sessionId:String(data.sessionId), challenge
  };
}

function verifiedRequestFingerprint(sessionId, completion) {
  const raw = JSON.stringify({
    sessionId,
    challengeId:completion.challengeId,
    solution:completion.solution,
    nextLevelMode:completion.nextLevelMode,
    nextTimedMode:completion.nextTimedMode,
    nextMarquezMode:completion.nextMarquezMode
  });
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

function normalizeVerifiedChallengeOptions(data, prefix = '') {
  const levelMode = data[prefix + 'levelMode'];
  const timedMode = data[prefix + 'timedMode'];
  const marquezMode = data[prefix + 'marquezMode'];
  if (!['base', 'mixed', 'decimal', 'decimal-mixed'].includes(levelMode) ||
      typeof timedMode !== 'boolean' || typeof marquezMode !== 'boolean') {
    throw new Error('Opcions de repte incorrectes.');
  }
  return {levelMode, timedMode, marquezMode};
}

function verifiedChallengeSubmissionRow(sessionId, challenge, submissionId, elapsedMs, points) {
  const proof = {
    challengeId:challenge.challengeId,
    puzzleIndex:challenge.puzzleIndex,
    baseValues:challenge.baseValues,
    levelMode:challenge.levelMode,
    decimal:challenge.decimal,
    clues:challenge.clues,
    special93:challenge.special93,
    timedMode:challenge.timedMode,
    elapsedMs
  };
  return [
    String(sessionId),
    String(challenge.puzzleIndex),
    JSON.stringify(proof),
    String(points),
    submissionId,
    new Date().toISOString()
  ];
}

function writeVerifiedSubmissionResponse(data, fingerprint, result, now) {
  const sheet = verifiedSubmissions();
  const existing = findVerifiedSubmission(String(data.submissionId));
  if (existing) {
    if (String(existing.values[1]) !== fingerprint ||
        String(existing.values[2]) !== String(data.sessionId)) {
      throw new Error('L’identificador d’enviament ja s’ha utilitzat amb altres dades.');
    }
    existing.sheet.getRange(existing.row, 4).setValue(JSON.stringify(result));
    return;
  }
  const row = sheet.getLastRow() + 1;
  writeVerifiedTextRow(sheet, row, 1, [
    String(data.submissionId), fingerprint, String(data.sessionId),
    JSON.stringify(result), now.toISOString()
  ]);
}

function finalizeVerifiedChallenge(data, completion, fingerprint, session, profile, challengeRow, now) {
  const challenge = JSON.parse(String(challengeRow.values[4]));
  const elapsedMs = Number(challengeRow.values[9]);
  const points = Number(challengeRow.values[10]);
  const proofSheet = verifiedProofs();
  const existingProof = findVerifiedPuzzle(String(data.sessionId), challenge.puzzleIndex);
  if (!existingProof) {
    const row = proofSheet.getLastRow() + 1;
    writeVerifiedTextRow(proofSheet, row, 1,
      verifiedChallengeSubmissionRow(
        String(data.sessionId), challenge, completion.submissionId, elapsedMs, points
      ));
  } else {
    let proof;
    try { proof = JSON.parse(String(existingProof[2])); } catch {}
    if (proof?.challengeId !== challenge.challengeId ||
        String(existingProof[4]) !== completion.submissionId ||
        Number(existingProof[3]) !== points) {
      throw new Error('El repte ja s’ha registrat amb altres dades.');
    }
  }
  const committedProofRows = readVerifiedProofRows(String(data.sessionId));
  const total = committedProofRows.reduce((sum, item) => sum + Number(item.values[3] || 0), 0);
  session.sheet.getRange(session.row, 11, 1, 3).setValues([[
    total,
    Math.max(...committedProofRows.map(item => Number(item.values[1]))),
    0
  ]]);
  const leaderboard = applyVerifiedLeaderboard(String(data.sessionId), profile, total, now);
  const nextChallenge = readVerifiedChallengeRows(String(data.sessionId)).length < VERIFIED_MAX_SESSION_PROOFS
    ? createVerifiedChallenge(session, profile, {
        levelMode:completion.nextLevelMode,
        timedMode:completion.nextTimedMode,
        marquezMode:completion.nextMarquezMode
      }, Utilities.getUuid().replace(/-/g, ''))
    : null;
  const result = {
    ...leaderboard,
    submissionId:completion.submissionId,
    challengeId:challenge.challengeId,
    requestFingerprint:fingerprint,
    puzzleIndex:challenge.puzzleIndex,
    acceptedPoints:points,
    elapsedMs,
    nextChallenge,
    newDailyLeader:Boolean(leaderboard.dailyBest &&
      leaderboard.dailyBest.name === profile.name &&
      leaderboard.dailyBest.school === profile.school &&
      leaderboard.dailyBest.score === total)
  };
  challengeRow.sheet.getRange(challengeRow.row, 8, 1, 5).setValues([[
    'completed', completion.submissionId, elapsedMs, points, JSON.stringify(result)
  ]]);
  writeVerifiedSubmissionResponse(data, fingerprint, result, now);
  SpreadsheetApp.flush();
  return result;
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

function submitVerifiedChallenge(data, receivedAt = new Date()) {
  const completion = normalizeVerifiedChallengeCompletion(data);
  const {session, profile} = requireVerifiedSession(data, true);
  const fingerprint = verifiedRequestFingerprint(String(data.sessionId), completion);
  const previous = findVerifiedSubmission(completion.submissionId);
  if (previous) {
    if (String(previous.values[1]) !== fingerprint ||
        String(previous.values[2]) !== String(data.sessionId)) {
      throw new Error('L’identificador d’enviament ja s’ha utilitzat amb altres dades.');
    }
    return {...JSON.parse(String(previous.values[3])), duplicate:true, newDailyLeader:false};
  }
  if (Date.parse(String(session.values[9])) <= Date.now()) {
    throw new Error('La sessió ha caducat; només es permeten reintents idempotents.');
  }
  const challengeRow = findVerifiedChallenge(completion.challengeId);
  if (!challengeRow || String(challengeRow.values[1]) !== String(data.sessionId)) {
    throw new Error('El repte no pertany a aquesta sessió.');
  }
  if (String(challengeRow.values[7]) === 'completed') {
    if (String(challengeRow.values[8]) !== completion.submissionId) {
      throw new Error('El repte ja s’ha completat amb un altre enviament.');
    }
    const response = JSON.parse(String(challengeRow.values[11]));
    if (response.requestFingerprint !== fingerprint) {
      throw new Error('L’identificador d’enviament ja s’ha utilitzat amb altres dades.');
    }
    writeVerifiedSubmissionResponse(data, fingerprint, response, new Date());
    return response;
  }
  const challenge = JSON.parse(String(challengeRow.values[4]));
  if (!verifiedSolutionMatches(challenge, completion.solution)) {
    throw new Error('La solució enviada no correspon al repte.');
  }
  if (String(challengeRow.values[7]) === 'issued') {
    const now = receivedAt instanceof Date ? receivedAt : new Date(receivedAt);
    const expiresAt = Date.parse(String(challengeRow.values[6]));
    if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
      challengeRow.sheet.getRange(challengeRow.row, 8).setValue('expired');
      throw new Error('El repte ha caducat; cal iniciar-ne un de nou.');
    }
    const elapsedMs = verifiedChallengeElapsedMs(challengeRow.values[5], now);
    const challenge = JSON.parse(String(challengeRow.values[4]));
    const points = verifiedChallengePoints(challenge, elapsedMs);
    challengeRow.sheet.getRange(challengeRow.row, 8, 1, 4).setValues([[
      'completing', completion.submissionId, elapsedMs, points
    ]]);
    challengeRow.values[7] = 'completing';
    challengeRow.values[8] = completion.submissionId;
    challengeRow.values[9] = elapsedMs;
    challengeRow.values[10] = points;
    challengeRow.values[11] = fingerprint;
  } else if (String(challengeRow.values[7]) !== 'completing' ||
      String(challengeRow.values[8]) !== completion.submissionId ||
      String(challengeRow.values[11]) !== fingerprint) {
    throw new Error('El repte no es pot completar amb aquest enviament.');
  }
  return finalizeVerifiedChallenge(
    data, completion, fingerprint, session, profile, challengeRow, new Date()
  );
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
    acceptedPuzzleIndexes, submissions,
    activeChallenge:activeVerifiedChallenge(sessionId)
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

function handleVerifiedPost(data, receivedAt = new Date()) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const clientAssertedFields = [
      'score', 'totalPoints', 'elapsedMs', 'duration', 'startedAt', 'completedAt',
      'hadError', 'timedBonusEligible', 'bonus', 'special93', 'baseValues', 'proofs',
      'seed', 'answers'
    ];
    if (data.protocolVersion !== VERIFIED_PROTOCOL ||
        clientAssertedFields.some(key => Object.prototype.hasOwnProperty.call(data, key))) {
      throw new Error('Versió incorrecta o camps de puntuació/temps del client rebutjats.');
    }
    if (data.action === 'beginVerifiedGame') return jsonResponse(createVerifiedSession(data));
    if (data.action === 'issuePuzzleChallenge') return jsonResponse(issueVerifiedChallenge(data));
    if (data.action === 'completePuzzleChallenge') {
      return jsonResponse(submitVerifiedChallenge(data, receivedAt));
    }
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
      'beginVerifiedGame', 'issuePuzzleChallenge', 'completePuzzleChallenge', 'getVerifiedStatus',
      'claimMilestoneGift', 'getGiftStatus'
    ].includes(data.action)) return handleVerifiedPost(data, new Date());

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