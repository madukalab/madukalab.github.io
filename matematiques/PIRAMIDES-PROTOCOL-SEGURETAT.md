# Protocol de registre segur de Piràmides numèriques

El servei de Google Apps Script que publica `rankingUrl` s'executa fora d'aquest repositori. La còpia modificada del seu codi és a `matematiques/piramides-ranking-apps-script.gs`; el client només funcionarà quan el web i el servei desplegat implementin versions compatibles del protocol.

## Contracte HTTP

Es conserva la lectura GET del rànquing i les operacions de registre d'escoles. Les noves operacions són POST JSON (el navegador continua enviant `text/plain;charset=utf-8` per evitar una petició CORS preflight).

### Inici de sessió verificada

Petició:

```json
{
  "action": "beginVerifiedGame",
  "protocolVersion": "piramides-proof-v1",
  "sessionId": "32 caràcters hexadecimals aleatoris",
  "clientNonce": "64 caràcters hexadecimals aleatoris",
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
  "protocolVersion": "piramides-proof-v1",
  "sessionId": "el mateix sessionId",
  "sessionToken": "token bearer aleatori de 64 caràcters hexadecimals",
  "seed": 123456789,
  "expiresAt": "2026-12-15T20:00:00.000Z"
}
```

El servidor ha de validar i limitar els camps del perfil; lligar el token, la seed, la identitat normalitzada, el nonce i l'expiració; i guardar la sessió de manera atòmica. El token és un bearer aleatori de vida limitada; el servidor només n'emmagatzema el SHA-256, no el token en clar. Si es repeteix un `sessionId`, es rebutja i el client ha de crear-ne un de nou. No hi ha cap clau fixa al client ni cal afegir-ne una a Script Properties. La seed del servidor s'utilitza amb el xorshift32 definit a `piramides-seguretat.js`; no és una clau ni un secret.

### Registre de proves

Petició:

```json
{
  "action": "submitPyramidProofs",
  "protocolVersion": "piramides-proof-v1",
  "sessionId": "…",
  "clientNonce": "…",
  "sessionToken": "…",
  "submissionId": "32 caràcters hexadecimals estables per a tots els reintents",
  "profile": {"name": "…", "school": "…", "schoolTown": "…", "grade": "5è"},
  "proofs": [{
    "puzzleIndex": 1,
    "baseValues": [1, 2, 3, 4],
    "levelMode": "mixed",
    "decimal": false,
    "clues": ["0:0", "0:3", "1:1", "1:2"],
    "special93": false,
    "marquezMode": false,
    "elapsedMs": 12000,
    "timedBonusEligible": true,
    "hadError": false
  }]
}
```

No s'envia cap `score` ni `totalPoints`. El servidor ha de rebutjar aquests camps si apareixen, comprovar el token i l'expiració, verificar que el perfil coincideix amb la sessió i que la base deriva de la seed del servidor per a aquell índex; també ha de validar nivell/pistes i recalcular els punts. Per al repte 93, la base ha de ser `[11,11,12,13]`; el servidor calcula el bonus i no n'accepta un import del client. El servidor d'aquest repositori limita cada enviament a 50 proves, cada sessió a 300 i cada índex a 10.000; també limita el temps declarat a 24 hores. El total s'obté sumant les proves validades, no d'un acumulat enviat pel client.

La transacció d'escriptura ha d'estar protegida amb un lock del servidor. La clau idempotent és `submissionId`: un reintent idèntic retorna el resultat original; el mateix ID amb contingut diferent es rebutja. Cada `puzzleIndex` només pot comptar una vegada dins la sessió. Després de validar-ho tot, el servidor calcula i aplica els punts. Resposta compacta:

```json
{
  "ok": true,
  "compact": true,
  "protocolVersion": "piramides-proof-v1",
  "submissionId": "…",
  "acceptedPoints": 1234,
  "sessionTotalPoints": 1234,
  "entries": [],
  "dailyBest": null
}
```

`acceptedPoints` i `sessionTotalPoints` són valors calculats pel servidor. Una prova invàlida no s'ha de registrar parcialment.

### Estat i recuperació

`getVerifiedStatus` rep la versió, `sessionId`, `clientNonce`, `sessionToken` i els `submissionIds` pendents. Retorna `sessionTotalPoints`, `acceptedPuzzleIndexes` i les respostes compactes idempotents. Les respostes d'estat no han de convertir una còpia local en una concessió de punts. Després de recuperar una resposta o reconnectar, el client ha d'actualitzar el GET del rànquing.

### Regal escolar

`claimMilestoneGift` rep `protocolVersion`, `claimId` (idempotència), sessió/token i perfil; no rep puntuació. `getGiftStatus` rep sessió/token i perfil. El servidor ha de decidir l'elegibilitat i aplicar exactament 10.000 punts una sola vegada, dins d'una transacció/lock. La regla recomanada és una reclamació per identitat normalitzada `name + school + grade`; si es necessita protecció contra suplantació entre àlies diferents, cal una identitat autenticada estable que el joc avui no té. El servidor ha de retornar també una reclamació prèvia per a aquesta identitat, fins i tot si el `claimId` del navegador és diferent. El registre de regal públic ha de tenir identificador generat pel servidor i mantenir-se exclòs del rànquing individual.

`localStorage`, les galetes, `claimId`, l'àlies i qualsevol nonce del navegador són dades no fiables; no són prova d'elegibilitat. Un `claimId` repetit amb la mateixa petició retorna la confirmació original; reutilitzar-lo amb dades diferents es rebutja. El client només mostra «recollit» després d'una resposta `claimed: true`, `awardedPoints: 10000` del servidor.

## Límit de confiança

El transcript del navegador no pot demostrar per si sol que una persona ha escrit les respostes, ni que `elapsedMs`, els errors o les opcions de bonus siguin reals. La seed emesa pel servidor permet reproduir els valors de la piràmide; el servidor recalcula i limita els punts en lloc de creure una xifra del client, però el client encara pot automatitzar respostes i declarar temps falsos. Per obtenir temps anti-trampa, cal emetre un repte per piràmide i mesurar-lo amb el rellotge del servidor, o eliminar el bonus de velocitat del còmput autoritatiu. Un joc iniciat offline sense token de sessió no genera proves registrables; els resultats de sessions verificades sí que poden quedar a la cua local per reintentar amb el mateix ID.

El codi Apps Script compartit rebut de l'usuari és a `matematiques/piramides-ranking-apps-script.gs`. El servidor crea els fulls de sessions, proves, enviaments i regals quan s'utilitzen per primer cop; no cal introduir cap credencial o clau. La publicació del Web App es gestiona des del projecte Apps Script vinculat al full i ha de conservar la URL configurada a `rankingUrl`.

`piramides-prova-lottie.html` és una pàgina de prova separada i encara usa el format antic de puntuació/regal; el nou `doPost` el rebutja intencionadament. No utilitzis aquesta pàgina per registrar resultats fins que es migri al mateix protocol.

## Validació local

Executa les simulacions amb:

```sh
node --test matematiques/piramides-seguretat.test.cjs
```
