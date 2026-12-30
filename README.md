# Kancode

Kanban-taulu, jonka tiketit Gemini-agentit toteuttavat alusta loppuun: suunnittelu, koodi, testit, pull request ja merge, kun CI on vihreä.

- Tuotanto: https://kancode.celssi.fi (Cloud Run `kancode`, europe-north1, GCP-projekti `celssi`)
- Agenttiajot: Cloud Run Job `kancode-runner` (Gemini 4 Argon Vertexissä)
- Data ja kirjautuminen: Firebase-projekti `kancode-celssi`

## Kehitys

```bash
npm install && (cd worker && npm install)
cp .env.example .env.local   # täytä arvot
npm run dev
```

Paikallinen palvelin käyttää Firestorea, Cloud Storagea ja application default -tunnuksilla. ADC-tilillä pitää olla oikeudet projekteihin `kancode-celssi` (Firestore) ja `celssi` (bucket `kancode-attachments`; Cloud Run Job vain pilviprofiilissa), muuten API-reitit palauttavat PERMISSION_DENIED. Liite-API lähettää GCS-kutsuihin `userProject=celssi` (ks. `GCS_USER_PROJECT`), jotta laskutus osuu oikeaan projektiin vaikka ADC-quota olisi `kancode-celssi`.

### Pilvi vs paikallinen dev

|                   | Tuotanto / pilvi                             | Paikallinen dev                |
| ----------------- | -------------------------------------------- | ------------------------------ |
| Runner            | `KANCODE_RUNNER_EXECUTOR=cloud_run` (oletus) | `local`                        |
| LLM               | `KANCODE_LLM_PROVIDER=gemini`                | `ollama` (+ Ollama ≥0.40)      |
| Firebase / GitHub | pilvi                                        | sama pilvi (ei emulaattoreita) |

Pilvessä agenttiajot käynnistyy Cloud Run Job `kancode-runner`, ja malli on Vertex Gemini (`gemini-4-argon`, ADC). Paikallisesti sama UI ja Firestore, mutta runner on koneellasi ja LLM on Ollama (`OLLAMA_BASE_URL`). Aseta `.env.local` kuten `.env.example` kommentit. Käynnistä dev ja halutessasi taustalle `npm run runner:local`, tai molemmat yhdellä komennolla `npm run dev:local` (runner kuuntelee jonoa; tiketin käynnistys dispatchaa myös suoraan).

```bash
# Yksi ajo käsin (debug)
cd worker && RUN_ID=<runId> WORKDIR=/tmp/kancode-repo node --env-file=../.env.local src/index.ts
```

Jonossa oleva ajo saa `runnerExecutor`-leiman (local vs cloud); vain sama ympäristö claimaa sen — pilvi ja `runner:local` eivät nappaa toistensa jonoa. **Useampi lokaali kone:** jokainen `runner:local` kirjoittaa heartbeatin `runners/{id}` (`KANCODE_RUNNER_ID`, oletus hostname) ja ottaa jonosta lokaaleja ajoja, enintään `KANCODE_MAX_CONCURRENT_RUNS` omalle koneelleen. Ajo saa `runnerId`-leiman. Pilkotun tiketin osat ajetaan samalla koneella kuin päätiketti (`Ticket.localRunnerId`); jos kone on ollut 3 min ilman heartbeatia, toinen kone ottaa ketjun. Toinen kone tarvitsee vain runnerin (ei webiä): `APP_URL=https://kancode.celssi.fi`, jotta GitHub-tokenit haetaan tuotannosta. Tiketin oma **ajokohde** (tiketin näkymän chip: Oletus / Pilvi / Lokaali) ohittaa kytkimen sen ajoille; pilkotun tiketin osat perivät sen, eikä kytkin siirrä näitä ajoja. Kojelaudan Koneet-osio näyttää, mitä kukin kone ajaa ja sen 24 h tilastot. Paikallisella Ollamalla transientti virhe (työkalu-JSON, 500, output-katto) saa **automaattisesti** uuden yrityksen: jopa 8× saman promptin sisällä ja enintään 8 koko-ajon uudelleenjonoa per tiketti (WIP haaraan; ks. `KANCODE_OLLAMA_*` `.env.example`). Manuaalinen “Aloita alusta” nollaa riskin ja autojonolaskurin; “Jatka agentti” ei. Ollama-ajoissa agentti käyttää oletuksena `effort: xhigh` (Qwen-malli hylkää usein medium/low). Paikallisella profiililla ajetaan oletuksena **yksi agentti kerrallaan**. `costUsd` paikallisissa ajoissa ei laske budjetteihin eikä näy UI:ssa dollarina (SDK:n arvio). **Pilko** luo osat `blockedBy`-ketjussa, **yhteisen haaran** (`splitSharedBranch`), linkit `splitFromTicketId` / `splitIntoTicketIds`, ja **yhden riskiarvion päätiketille** (ensimmäinen osa arvioi koko ketjun; seuraavat osat perivät suunnitelman) ja käynnistää ensimmäisen automaattisesti; kun osa valmistuu (`done`), `queueUnblocked` jonottaa seuraavan. **Ollama vakaus:** pidä vain Kancode käyttämässä `11434`:ää (`OLLAMA_NUM_PARALLEL=1` Homebrew-palvelussa); älä aja toista Claude Code -sessiota samaan Ollamaan tikettien ajon aikana. Token-mittarit: pilvessä SDK `modelUsage`; Ollamalla stream `message_start` / `message_delta` (`includePartialMessages`, Ollama ≥0.40).

**Edistyminen gitissä:** epäonnistuessa, Ollama-autojonossa, `needs_input`-tauolla ja **10 min välein** (paikallisesti 20 min; `KANCODE_WIP_CHECKPOINT_MS`) worker commitoi ja pushaa WIP:n tiketin haaraan; seuraava ajo jatkaa samaa branchia ja näkee aiemmat commitit (`loadPriorWork`). Automaattijono ja riippuvuusjonot eivät käytä `restart: true` (riski ja `ollamaAutoRetries` säilyvät). Käyttäjän “Käynnistä uudelleen” nollaa tarkoituksella.

**Paikallisen ajon nopeutukset** (vain `KANCODE_RUNNER_EXECUTOR=local` / Ollama, pilviajo ennallaan):

- **Checkout säilyy ajojen välillä:** yksi hakemisto per repo (`$WORKDIR-repos/<owner>__<repo>`), joka päivitetään `fetch` + `reset` -komennoilla. Ignoroidut tiedostot, kuten `node_modules`, säilyvät, ja viiterepot päivitetään samalla tavalla. Käytössä vain, kun ajoja on yksi kerrallaan; pois päältä asetuksella `KANCODE_REUSE_CHECKOUT=0`.
- **Setup ohitetaan,** kun setup-komennot ja lukkotiedostot (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `go.sum` …) ovat samat kuin edellisessä onnistuneessa setupissa. Leima on tiedostossa `.git/kancode-setup-hash`.
- **Uusintayritys jatkaa katkennutta keskustelua** eikä aloita alusta. Työkalu-JSONin 500 jää samaan ajoon: tikettiä ei merkitä epäonnistuneeksi eikä keskustelua aloiteta alusta. Puhtaalta pöydältä aloitetaan vain, kun malli sai kuvan, jota se ei voi lukea.
- **Riskiarvio ajetaan omassa sessiossaan,** ja toteuttaja saa vain suunnitelman. Asetus `KANCODE_OLLAMA_SEPARATE_ASSESS=0` palauttaa yhteisen session.
- **Katselmoinnin korjauskierroksia on oletuksena 1** (`KANCODE_OLLAMA_REVIEW_FIX_ROUNDS`, `0` = vain katselmointi). Reviewer ei aja testejä uudelleen, ja toteuttajaa ohjeistetaan ajamaan vain kohdennettuja tarkistuksia. Korjauksen jälkeen epäonnistuneet tarkistukset ajetaan ensin ja muut vasta niiden mentyä läpi.
- **Ajo vapauttaa jonon heti PR:n jälkeen,** joten seuraava ajo ei odota 20 s:n CI-viivettä. Paikallinen dispatcher kuuntelee jonoa (`onSnapshot`) ja käynnistää ajot heti; varapollaus 5 min välein (`KANCODE_DISPATCH_INTERVAL_MS`) säästää Firestoren kiintiötä.
- **Dispatcher pitää mallin ladattuna** (`keep_alive`, oletuksena `-1`, `KANCODE_OLLAMA_KEEP_ALIVE`) ja varoittaa, jos ladatun mallin konteksti on alle 32k. Silloin aseta `OLLAMA_CONTEXT_LENGTH` tai `num_ctx`.
- **Kontekstin koko** (`KANCODE_OLLAMA_CONTEXT_WINDOW`, oletus 65536) pitää asettaa samaksi kuin mallin `num_ctx`. Muuten llama-server katkaisee vastauksen kesken työkalukutsun ("invalid tool call arguments … unexpected end of JSON input"). Dispatcher varoittaa, jos ladattu konteksti on pienempi.
- **Ajon stdout ja stderr menevät tiedostoon** `$TMPDIR/kancode-logs/<runId>.log` (`KANCODE_RUNNER_LOG_DIR`).

## GitHub App

Kancode käyttää omaa GitHub Appia (Settings → Developer settings → GitHub Apps → New):

- Webhook URL: `https://kancode.celssi.fi/api/github/webhook`, secret = Secret Managerin `KANCODE_GITHUB_WEBHOOK_SECRET`
- Repository permissions: Contents RW, Pull requests RW, Workflows RW, Checks R, Commit statuses R, Actions R, Metadata R
- Events: Check suite, Check run, Status, Pull request, Pull request review, Issue comment, Push
  - Pull request review ja Issue comment: ihmisen palaute PR:ssä käynnistää katselmointikorjauksen. Jos GitHub ei tarjoa Issue comment -eventtiä, lisää Issues R -oikeus.
  - Push: kun päähaara liikkuu, konfliktiin joutuneet PR:t saavat korjausajon.
  - Check suite, Check run ja Status päähaarassa: merge-commitin tarkistukset ovat tiketin deploy (ks. alla).
- Tallenna App ID, slug ja private key Secret Manageriin (`KANCODE_GITHUB_APP_ID`, `KANCODE_GITHUB_APP_SLUG`, `KANCODE_GITHUB_APP_PRIVATE_KEY`) ja asenna app haluttuihin repoihin.

## Ilmoitukset (Web Push)

Luo VAPID-avaimet kerran (`npx web-push generate-vapid-keys`) ja tallenna ne Secret Manageriin nimillä `KANCODE_VAPID_PUBLIC_KEY` ja `KANCODE_VAPID_PRIVATE_KEY` **ennen deployta** – `cloudbuild.yaml` liittää ne palveluun ja runneriin. Ilmoitukset otetaan käyttöön laitekohtaisesti valikosta tai tiketin etenemispalkin napista _Ilmoita, kun deploy valmistuu_; iOS:ssä vain kotivalikkoon asennetussa sovelluksessa.

### Deployn seuranta

Kun tiketin PR mergetään, Kancode tallentaa merge-commitin (`deploy`-kenttä, tila `pending`). Merge-commitin tarkistukset päähaarassa ovat tiketin deploy: kun ne kaikki ovat valmiit ja vihreät, deploy on valmis, ja kun jokin epäonnistuu, deploy on epäonnistunut. Tämä toimii, kun deploy-putki raportoi tuloksensa GitHubiin, kuten Cloud Buildin GitHub-trigger (`cloudbuild.yaml` deployaa viimeisenä vaiheena). Tuloksesta tulee tiketille kommentti, aikaleima etenemispalkkiin ja ilmoitus kaikille tilatuille laitteille. Jos webhook jää tulematta, tikitys kysyy odottavat deployt GitHubista vuorokauden ajan. Repossa, jonka päähaaraan mikään ei raportoi, deploy jää odottamaan.

## MCP

Kancode on myös MCP-palvelin (`/api/mcp`, Streamable HTTP). Kirjautumiseen käy kaksi tapaa:

- **API-avain (bearer):** luo avain valikosta _API-avaimet (MCP)_ ja lisää se Claude Codeen dialogin näyttämällä komennolla (`Authorization: Bearer kc_…`).
- **OAuth 2.1:** claude.ai:n connector ja muut OAuthia tukevat asiakkaat käyttävät pelkkää osoitetta `https://kancode.celssi.fi/api/mcp`. Asiakas löytää valtuutuspalvelimen 401-vastauksen `WWW-Authenticate`-otsakkeesta (`/.well-known/oauth-protected-resource`), rekisteröityy dynaamisesti (`/api/oauth/register`) ja ohjaa sinut sivulle `/oauth/authorize`. Siellä kirjaudut sallitulla tilillä ja hyväksyt yhteyden. Koodinvaihto käyttää PKCE:tä (S256). Access token on voimassa tunnin ja refresh token 30 päivää, ja refresh token vaihtuu jokaisella käytöllä. Yhteydet näkyvät ja katkaistaan samassa _API-avaimet_-dialogissa.

Työkalut: projektit, tiketit, tiketin luonti, hionta, muokkaus (otsikko, kuvaus, prioriteetti) ja pilkkominen, tilan siirto käsin Backlogiin tai Doneen, riippuvuudet, agentin käynnistys ja pysäytys, vastaus agentille, riskiarvion hyväksyntä, merge ja tiketin poisto.

Projektin asetuksissa voi lisäksi antaa agentille omia MCP-palvelimia (HTTP, SSE tai stdio). Niiden otsakkeet ja ympäristömuuttujat tallennetaan vain palvelimen luettavaan dokumenttiin.

## Ajastettu tikitys (Cloud Scheduler)

Webhookit ja päättyvät ajot vievät jonoa eteenpäin. `POST /api/tick` paikkaa sen, mitä ne eivät huomaa: jumiutuneet ajot (ei heartbeatia 10 minuuttiin) merkitään epäonnistuneiksi ja jonossa olevat käynnistetään. Lisäksi PR:t, joiden CI on ollut odotustilassa yli 30 minuuttia, ja yli 10 minuuttia odottaneet deployt luetaan GitHubista, ja vanhentuneet OAuth-tokenit poistetaan. Reitti hyväksyy vain Googlen allekirjoittaman OIDC-tokenin palvelutililtä `kancode-scheduler@celssi.iam.gserviceaccount.com` (vaihdettavissa ympäristömuuttujalla `TICK_SERVICE_ACCOUNT`). Kertaluontoinen asennus:

```bash
gcloud iam service-accounts create kancode-scheduler --project=celssi
gcloud scheduler jobs create http kancode-tick --project=celssi --location=europe-west1 \
  --schedule="*/10 * * * *" --http-method=POST --uri=https://kancode.celssi.fi/api/tick \
  --oidc-service-account-email=kancode-scheduler@celssi.iam.gserviceaccount.com \
  --oidc-token-audience=https://kancode.celssi.fi/api/tick
```

## Tiketit

- **Riippuvuudet:** tiketille voi valita saman projektin tikettejä, joiden pitää valmistua ensin. Jos käynnistät tiketin, jonka riippuvuudet ovat kesken, se jää Todo-sarakkeeseen odottamaan. Agentti aloittaa, kun viimeinen riippuvuus on valmis. Silmukat estetään.
- **Liitteet:** kuvat (PNG, JPEG, WebP, GIF) ja dokumentit (PDF, teksti/loki, Markdown, CSV, JSON, YAML), enintään 10 Mt. Agentti lukee ne Read-työkalulla.
- **Poisto:** tiketin poisto pysäyttää ajon, sulkee keskeneräisen PR:n, poistaa haaran sekä ajot, keskustelun ja liitteet. Projektin irrotus tekee saman kaikille projektin tiketeille.
- **CI-korjauksen auto-merge:** jos `fix_ci`-ajo muuttaa olemassa olevia testejä, lisää ohituksia, tai muokkaa, poistaa, nimeää uudelleen tai lisää agentin ohjetiedostoja (`CLAUDE.md`, `AGENTS.md` yms.), CI-asetuksia tai lint-/muotoilu-/tyyppi-/kattavuusasetuksia, automaattinen merge pysähtyy ihmisen tarkistettavaksi. Toteutus- ja katselmointikorjausajot eivät jää tähän porttiin. Aiempi pysäytys säilyy, vaikka myöhempi CI-korjaus olisi siisti.

## Tarkistukset

`npm run check` ajetaan GitHub Actionsissa jokaiselle PR:lle ja pushille (`.github/workflows/check.yml`), ja Cloud Build ajaa sen ennen kuin imaget pushataan ja deployataan.

## Deploy

Push `main`-haaraan käynnistää Cloud Build -triggerin `kancode` (`cloudbuild.yaml`), joka ajaa tarkistukset ja buildaa ja deployaa sekä palvelun että runner-jobin. Firestoren säännöt ja indeksit deployataan erikseen: `firebase deploy --only firestore`.
