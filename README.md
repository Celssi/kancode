# Kancode

Kanban-taulu, jonka tiketit Claude-agentit toteuttavat alusta loppuun: suunnittelu, koodi, testit, pull request ja merge, kun CI on vihreä.

- Tuotanto: https://kancode.celssi.fi (Cloud Run `kancode`, europe-north1, GCP-projekti `celssi`)
- Agenttiajot: Cloud Run Job `kancode-runner` (Claude Agent SDK)
- Data ja kirjautuminen: Firebase-projekti `kancode-celssi`

## Kehitys

```bash
npm install && (cd worker && npm install)
cp .env.example .env.local   # täytä arvot
npm run dev
```

Paikallinen palvelin käyttää Firestorea, Cloud Storagea ja Cloud Run Jobia application default -tunnuksilla. ADC-tilillä pitää olla oikeudet projekteihin `kancode-celssi` (Firestore) ja `celssi` (bucket `kancode-attachments`, job `kancode-runner`), muuten API-reitit palauttavat PERMISSION_DENIED.

Runnerin voi ajaa paikallisesti yhdelle ajolle:

```bash
cd worker && RUN_ID=<runId> WORKDIR=/tmp/kancode-repo node --env-file=../.env.local src/index.ts
```

## GitHub App

Kancode käyttää omaa GitHub Appia (Settings → Developer settings → GitHub Apps → New):

- Webhook URL: `https://kancode.celssi.fi/api/github/webhook`, secret = Secret Managerin `KANCODE_GITHUB_WEBHOOK_SECRET`
- Repository permissions: Contents RW, Pull requests RW, Workflows RW, Checks R, Commit statuses R, Actions R, Metadata R
- Events: Check suite, Check run, Status, Pull request, Pull request review, Issue comment, Push
  - Pull request review ja Issue comment: ihmisen palaute PR:ssä käynnistää katselmointikorjauksen. Jos GitHub ei tarjoa Issue comment -eventtiä, lisää Issues R -oikeus.
  - Push: kun päähaara liikkuu, konfliktiin joutuneet PR:t saavat korjausajon.
- Tallenna App ID, slug ja private key Secret Manageriin (`KANCODE_GITHUB_APP_ID`, `KANCODE_GITHUB_APP_SLUG`, `KANCODE_GITHUB_APP_PRIVATE_KEY`) ja asenna app haluttuihin repoihin.

## Ilmoitukset (Web Push)

Luo VAPID-avaimet kerran (`npx web-push generate-vapid-keys`) ja tallenna ne Secret Manageriin nimillä `KANCODE_VAPID_PUBLIC_KEY` ja `KANCODE_VAPID_PRIVATE_KEY` **ennen deployta** – `cloudbuild.yaml` liittää ne palveluun ja runneriin. Ilmoitukset otetaan käyttöön laitekohtaisesti valikosta; iOS:ssä vain kotivalikkoon asennetussa sovelluksessa.

## MCP

Kancode on myös MCP-palvelin (`/api/mcp`, Streamable HTTP). Luo avain valikosta _API-avaimet (MCP)_ ja lisää se Claude Codeen dialogin näyttämällä komennolla. Työkalut: projektit, tiketit, tiketin luonti ja hionta, agentin käynnistys ja pysäytys, vastaus agentille, riskiarvion hyväksyntä ja merge. claude.ai:n connectorit vaativat OAuthin, jota ei ole toteutettu.

Projektin asetuksissa voi lisäksi antaa agentille omia MCP-palvelimia (HTTP, SSE tai stdio). Niiden otsakkeet ja ympäristömuuttujat tallennetaan vain palvelimen luettavaan dokumenttiin.

## Deploy

Push `main`-haaraan käynnistää Cloud Build -triggerin `kancode` (`cloudbuild.yaml`), joka buildaa ja deployaa sekä palvelun että runner-jobin.
