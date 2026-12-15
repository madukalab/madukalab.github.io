# Protocol de reptes verificats de Piràmides numèriques

El client i el codi Apps Script d'aquest repositori fan servir `piramides-challenge-v2`. El servei públic de Google Apps Script és extern al repositori: cal actualitzar-lo i desplegar-ne una versió nova manualment abans que el lloc web pugui registrar partides amb aquest protocol. El codi del servei és `matematiques/piramides-ranking-apps-script.gs`.

## Confiança i límits

- El navegador genera `sessionId`, `clientNonce`, `challengeRequestId` i `submissionId` amb l'API criptogràfica del navegador. Són identificadors i claus d'idempotència, no proves de confiança.
- En iniciar una sessió, el servidor conserva el token només com a hash i una seed privada. No retorna la seed al navegador.
- El servidor genera i desa cada repte abans de retornar-ne les dades. El repte conté la base, les pistes, el nivell i les opcions; el servidor conserva l'hora d'emissió i l'expiració.
- Per completar-lo, el navegador envia els deu valors de la piràmide, de la base fins al cim. El servidor els compara amb la solució calculada a partir del repte desat. Una solució incorrecta no suma punts.
- El servidor calcula el temps amb l'hora d'emissió desada i el seu propi rellotge en rebre la compleció. No accepta temps, puntuació, errors, bonus, seed ni índex de piràmide declarats pel client. Els reptes exigeixen un mínim de 5 segons i caduquen al cap de 15 minuts.
- El lock d'Apps Script protegeix les escriptures. Un `submissionId` idempotent queda lligat al repte, la solució i les opcions del repte següent. Cada repte només es compta una vegada. El límit és de 300 reptes per sessió i 10 sessions recents per perfil.
- Això no demostra que una persona hagi resolt la piràmide: un programa pot calcular la solució correcta i esperar el temps mínim. Tampoc no autentica la identitat real de l'àlies. El protocol evita puntuacions o temps triats lliurement pel navegador, no l'automatització ni la suplantació.

## Contracte HTTP

Es mantenen les lectures GET del rànquing i els registres d'escoles. Les operacions següents són POST JSON amb `Content-Type: text/plain;charset=utf-8` per evitar CORS preflight.

### Inici de sessió i primer repte

Petició:

```json
{
  "action": "beginVerifiedGame",
  "protocolVersion": "piramides-challenge-v2",
  "sessionId": "32 caràcters hexadecimals aleatoris",
  "clientNonce": "64 caràcters hexadecimals aleatoris",
  "challengeRequestId": "32 caràcters hexadecimals aleatoris",
  "levelMode": "mixed",
  "timedMode": true,
  "marquezMode": false,
  "profile": {
    "name": "Àlies normalitzat",
    "school": "Escola canònica",
    "schoolTown": "Municipi",
    "grade": "5è"
  }
}
```

Resposta:

```json
{
  "ok": true,
  "compact": true,
  "protocolVersion": "piramides-challenge-v2",
  "sessionId": "el mateix identificador",
  "sessionToken": "token bearer aleatori",
  "expiresAt": "2026-12-15T20:00:00.000Z",
  "challenge": {
    "challengeId": "32 caràcters hexadecimals",
    "puzzleIndex": 1,
    "baseValues": [1, 2, 3, 4],
    "levelMode": "mixed",
    "decimal": false,
    "clues": ["0:0", "0:3", "1:1", "1:2"],
    "special93": false,
    "marquezMode": false,
    "timedMode": true,
    "expiresAt": "2026-12-15T20:15:00.000Z"
  }
}
```

No s'ha de retornar la seed. El servidor normalitza i valida el perfil, comprova que l'escola existeix, genera token i seed al servidor i desa la sessió i el primer repte sota un lock. Els IDs de sessió duplicats es rebutgen; el client inicia una sessió nova si no rep una resposta vàlida.

### Emissió d'un altre repte

Després d'una compleció correcta, la resposta ja inclou el repte següent. `issuePuzzleChallenge` s'utilitza per recuperar-se si la sessió no té cap repte actiu (per exemple, després que caduqui). `requestId` s'ha de conservar per als reintents de la mateixa petició.

```json
{
  "action": "issuePuzzleChallenge",
  "protocolVersion": "piramides-challenge-v2",
  "sessionId": "…",
  "clientNonce": "…",
  "sessionToken": "…",
  "requestId": "32 caràcters hexadecimals idempotents",
  "profile": {"name": "…", "school": "…", "schoolTown": "…", "grade": "5è"},
  "levelMode": "decimal",
  "timedMode": false,
  "marquezMode": true
}
```

La resposta retorna `ok`, `compact`, `protocolVersion`, `sessionId` i `challenge` amb la mateixa forma que el repte inicial. Si ja hi ha un repte actiu, el servidor el retorna en lloc de crear-ne un altre.

### Compleció de repte

Petició:

```json
{
  "action": "completePuzzleChallenge",
  "protocolVersion": "piramides-challenge-v2",
  "sessionId": "…",
  "clientNonce": "…",
  "sessionToken": "…",
  "submissionId": "32 caràcters hexadecimals estables per als reintents",
  "challengeId": "ID del repte emès pel servidor",
  "profile": {"name": "…", "school": "…", "schoolTown": "…", "grade": "5è"},
  "solution": [1, 2, 3, 4, 3, 5, 7, 8, 12, 20],
  "nextLevelMode": "mixed",
  "nextTimedMode": true,
  "nextMarquezMode": false
}
```

`solution` conté exactament deu enters: les quatre caselles de la base, les tres de la fila següent, les dues de l'altra i el cim. El servidor la compara amb la solució calculada. Els camps `score`, `totalPoints`, `elapsedMs`, `duration`, `startedAt`, `completedAt`, `hadError`, `timedBonusEligible`, `bonus`, `special93`, `baseValues`, `proofs` i `seed` es rebutgen si el client els envia.

El servidor calcula els punts amb la durada entre l'emissió desada i la petició de compleció. Aplica els multiplicadors de nivell, el bonus de contrarellotge i, si escau, el bonus especial 93 a partir de les opcions desades al repte, mai de claims del client. Retorna `acceptedPoints`, `sessionTotalPoints`, `submissionId`, `challengeId`, `puzzleIndex`, `elapsedMs` calculat al servidor i `nextChallenge` (o `null` en arribar al límit). Un reintent idèntic rep la resposta original; reutilitzar `submissionId` amb contingut diferent es rebutja.

### Recuperació d'estat

`getVerifiedStatus` rep `protocolVersion`, `sessionId`, `clientNonce`, `sessionToken`, el perfil i els `submissionIds` pendents. Retorna els punts totals del servidor, els índexs acceptats, les respostes idempotents i `activeChallenge` si n'hi ha. El client desa la cua amb el mateix `submissionId` abans d'enviar-la i només l'elimina després de confirmació o recuperació del servidor. La pàgina actualitza el rànquing després d'una confirmació.

### Regal escolar

`claimMilestoneGift` i `getGiftStatus` mantenen el contracte del protocol anterior amb `protocolVersion` actual, sessió/token i perfil. El servidor no ha d'acceptar cap puntuació enviada pel navegador. Desa una reclamació per identitat normalitzada `name + school + grade` sota lock, i un reintent del mateix claim o una identitat que ja l'hagi reclamat retorna la confirmació existent. `localStorage`, les galetes, l'àlies i els IDs del client no autentiquen una persona; caldria una identitat autenticada estable per evitar suplantacions entre àlies diferents.

## Desplegament d'Apps Script

1. Obre el projecte Apps Script vinculat al full del rànquing i substitueix el codi del servei pel contingut actual de `piramides-ranking-apps-script.gs`.
2. Desa'l i crea una versió nova del desplegament del tipus Web App, mantenint la URL configurada al client i els permisos d'accés que ja utilitza el rànquing.
3. Executa una petició de prova per iniciar sessió i comprova que s'hagin creat els fulls `Sessions verificades`, `Reptes emesos`, `Proves validades`, `Enviaments validats` i `Regals verificats`.
4. Publica el canvi del lloc web només quan el Web App nou respongui amb `piramides-challenge-v2`. El client antic `piramides-proof-v1` queda intencionadament incompatible i no pot enviar puntuacions al protocol nou.

No s'hi inclouen credencials, secrets ni cap clau que calgui configurar manualment. La pàgina separada `piramides-prova-lottie.html` no forma part d'aquest client i les seves peticions antigues es rebutgen.

## Proves locals

```sh
node --test matematiques/piramides-seguretat.test.cjs
```
