# CdS Tascabile

Web app personale (PWA, funziona offline) per consultare il Codice della Strada:

- **Cerca** per articolo (`171`, `7 c.14`, `9-bis`) o per parola (`ZTL`, `casco`, `sosta disabili`), con sinonimi.
- **Infrazioni**: prontuario con il combinato disposto (precetto + sanzione), importi, punti, sanzioni accessorie e formula per il verbale.
- **Codice**: testo integrale vigente per Titoli e Capi, con rimandi cliccabili tra articoli.
- **Marsala**: archivio delle ordinanze sulla circolazione pubblicate all'albo pretorio, con avviso Telegram.

## Automazioni (GitHub Actions)
| Workflow | Quando | Cosa fa |
|---|---|---|
| `aggiorna-cds.yml` | ogni lunedì | scarica da Normattiva il testo vigente (Akoma Ntoso) e rigenera `data/cds.json` |
| `albo-marsala.yml` | 5 volte al giorno | legge l'albo JCityGov, archivia le ordinanze sulla viabilità (PDF estratto dal .p7m) e avvisa su Telegram |
| `pages.yml` | dopo ogni modifica | pubblica il sito su GitHub Pages |

Secrets da impostare (Settings → Secrets and variables → Actions): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

## File
- `data/prontuario.json` — schede infrazioni (modificabili a mano: aggiungi una voce copiando una esistente)
- `data/sinonimi.json` — sinonimi per la ricerca
- `data/cds.json` — generato automaticamente, non modificarlo a mano
- `data/ordinanze.json`, `ordinanze/` — archivio generato dal monitor

Strumento di consultazione: fa fede il testo ufficiale pubblicato in Gazzetta Ufficiale / Normattiva.

## Note per gli aggiornamenti
- A ogni modifica di `app.js`, `styles.css` o `index.html` cambia la versione `V` in `sw.js` (es. `cds-v12`): i telefoni mostrano il banner "Aggiorna".
- I file in `data/` arrivano sempre aggiornati (prima la rete, poi la copia offline): non serve cambiare `V`.
- Qualità della ricerca: `python3 -m http.server 8765 &` e poi `python3 tests/test_ricerca.py` (deve restare ≥ 95% tra i primi 3).
- Segnalazioni dei colleghi: indirizzo email in `data/config.json`.
- Controllo albo: GitHub esegue le programmazioni con ritardi anche di ore. Per avvisi puntuali si può far partire il workflow da un servizio esterno (es. cron-job.org) con una chiamata `workflow_dispatch`.
