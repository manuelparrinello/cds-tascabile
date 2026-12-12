#!/usr/bin/env python3
"""Controlla l'albo pretorio del Comune di Marsala (piattaforma JCityGov),
archivia le ordinanze sulla circolazione stradale e avvisa su Telegram.

Variabili d'ambiente (facoltative): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, APP_URL
"""
import base64, datetime as dt, html, json, os, re, subprocess, sys, tempfile, time
import requests
from bs4 import BeautifulSoup

HOST = "https://marsala.trasparenza-valutazione-merito.it"
LIST_URL = HOST + "/web/trasparenza/papca-ap/-/papca/igrid/20995/12970"
NEXT_URL = (HOST + "/web/trasparenza/papca-ap?p_p_id=jcitygovalbopubblicazioni_WAR_jcitygovalbiportlet"
            "&p_p_lifecycle=0&p_p_state=pop_up&p_p_mode=view"
            "&_jcitygovalbopubblicazioni_WAR_jcitygovalbiportlet_action=mostraLista"
            "&_jcitygovalbopubblicazioni_WAR_jcitygovalbiportlet_paginationAction=NEXT")
DETAIL_URL = HOST + "/web/trasparenza/papca-ap/-/papca/display/{id}"
DATA = "data/ordinanze.json"
PDF_DIR = "ordinanze"

# Ordinanze dirigenziali: si tengono solo quelle sulla circolazione
VIABILITA = re.compile(r"CIRCOLAZION|SOSTA|TRANSITO|VIABILIT|TRAFFICO|ZTL|SENSO UNICO|SENSO DI MARCIA|SENSO ALTERNATO|"
                       r"VELOCIT|PARCHEGG|STALL|CARREGGIAT|CHIUSURA AL|INTERDIZIONE|ISOLA PEDONALE|AREA PEDONALE|"
                       r"PEDONALIZZ|SEGNALETICA|DOSSI|RIMOZIONE FORZATA|MEZZI PESANTI|AUTOBUS|PISTA CICLABILE", re.I)
ESCLUDI = re.compile(r"INGIUNZIONE|ARCHIVIAZIONE|COMMERCIO E REGOLAMENTI", re.I)

UA = {"User-Agent": "Mozilla/5.0 (CdS Tascabile; monitor albo personale)"}


def clean(s):
    return re.sub(r"\s+", " ", s or "").strip()


def lista(session):
    r = session.get(LIST_URL, headers=UA, timeout=60)
    r.raise_for_status()
    righe, visti = [], set()
    pagina = r.text
    for _ in range(80):
        soup = BeautifulSoup(pagina, "html.parser")
        nuove = 0
        for tr in soup.select("tr[data-id]"):
            i = tr["data-id"]
            if i in visti:
                continue
            visti.add(i); nuove += 1
            cat = clean(tr.select_one(".categoria").get_text(" ")) if tr.select_one(".categoria") else ""
            righe.append({
                "id": i,
                "registro": clean(tr.select_one(".annonumeroregistrazione").get_text()) if tr.select_one(".annonumeroregistrazione") else "",
                "categoria": cat,
                "oggetto": clean(tr.select_one(".oggetto").get_text(" ")) if tr.select_one(".oggetto") else "",
            })
        if not nuove:
            break
        time.sleep(0.6)
        pagina = session.get(NEXT_URL, headers=UA, timeout=60).text
    return righe


def dettaglio(session, i):
    r = session.get(DETAIL_URL.format(id=i) + "?p_p_state=pop_up", headers=UA, timeout=60)
    r.raise_for_status()
    soup = BeautifulSoup(r.text, "html.parser")
    campi = {}
    for tr in soup.select("tr"):
        lab = tr.select_one(".label")
        tds = tr.find_all("td")
        if lab and len(tds) >= 2:
            campi[clean(lab.get_text())] = clean(tds[1].get_text(" "))
    allegati = []
    for tr in soup.select("tr[data-chiave-allegato]"):
        a = tr.find("a", onclick=True)
        url = None
        if a:
            m = re.search(r"atob\('([A-Za-z0-9+/=]+)'\)", a["onclick"])
            if m:
                url = base64.b64decode(m.group(1)).decode("utf-8", "replace")
        tds = tr.find_all("td")
        allegati.append({"titolo": clean(tds[0].get_text()) if tds else "", "descr": clean(tds[1].get_text()) if len(tds) > 1 else "",
                         "mime": tr.get("data-mimetype", ""), "url": url})
    return campi, allegati


def estrai_pdf(session, url, dest):
    """Scarica l'allegato; se è un .p7m firmato estrae il PDF contenuto."""
    r = session.get(url, headers=UA, timeout=120)
    r.raise_for_status()
    data = r.content
    if not data.startswith(b"%PDF"):
        with tempfile.NamedTemporaryFile(delete=False) as f:
            f.write(data); src = f.name
        for form in ("DER", "PEM", "SMIME"):
            out = subprocess.run(["openssl", "smime", "-verify", "-noverify", "-inform", form, "-in", src],
                                 capture_output=True)
            if out.returncode == 0 and out.stdout.startswith(b"%PDF"):
                data = out.stdout
                break
            out = subprocess.run(["openssl", "cms", "-verify", "-noverify", "-inform", form, "-in", src],
                                 capture_output=True)
            if out.returncode == 0 and out.stdout.startswith(b"%PDF"):
                data = out.stdout
                break
        os.unlink(src)
    if not data.startswith(b"%PDF"):
        return None, ""
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "wb") as f:
        f.write(data)
    testo = ""
    try:
        testo = subprocess.run(["pdftotext", "-layout", dest, "-"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace")
    except Exception:
        pass
    return dest, testo


def data_iso(s):
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})", s or "")
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else ""


def telegram(testo):
    tok, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not tok or not chat:
        print("Telegram non configurato:\n" + testo)
        return
    r = requests.post(f"https://api.telegram.org/bot{tok}/sendMessage",
                      data={"chat_id": chat, "text": testo, "parse_mode": "HTML", "disable_web_page_preview": "true"}, timeout=30)
    if not r.ok:
        print("Errore Telegram:", r.status_code, r.text[:300])


def main():
    with open(DATA, encoding="utf-8") as f:
        db = json.load(f)
    archivio = {o["id"]: o for o in db.get("ordinanze", [])}
    primo_giro = not archivio and not db.get("meta", {}).get("ultimo_controllo")

    s = requests.Session()
    righe = lista(s)
    print(f"Atti in pubblicazione: {len(righe)}")
    candidati = []
    for r in righe:
        cat = r["categoria"].upper()
        if "ORDINANZA" not in cat or "MARITTIMA" in cat:
            continue
        sindacale = "SINDACALE" in cat
        if ESCLUDI.search(r["oggetto"]):
            continue
        if not sindacale and not VIABILITA.search(r["oggetto"]):
            continue
        candidati.append(r)
    print(f"Ordinanze pertinenti: {len(candidati)}")

    nuove = []
    adesso = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    for r in candidati:
        if r["id"] in archivio:
            continue
        try:
            campi, allegati = dettaglio(s, r["id"])
        except Exception as e:
            print("Dettaglio non leggibile", r["id"], e)
            continue
        tipo = "Ordinanza sindacale" if "SINDACALE" in r["categoria"].upper() else "Ordinanza dirigenziale"
        anno = campi.get("Anno atto", "")
        numero = campi.get("Numero atto", "")
        o = {
            "id": r["id"],
            "tipo": tipo,
            "numero": f"{numero}/{anno}" if numero else "",
            "data": data_iso(campi.get("Data atto") or campi.get("Data documento")),
            "oggetto": campi.get("Oggetto") or r["oggetto"],
            "proponente": campi.get("Proponente", ""),
            "pubblicazione": campi.get("Periodo Pubblicazione", ""),
            "registro": r["registro"],
            "url": DETAIL_URL.format(id=r["id"]),
            "rilevata": adesso,
        }
        princ = next((a for a in allegati if a["url"] and "principale" in a["descr"].lower()), None) or next((a for a in allegati if a["url"]), None)
        if princ:
            nome = re.sub(r"[^0-9A-Za-z_-]", "_", f"{anno or 'x'}_{numero or r['id']}_{r['id']}")
            try:
                pdf, testo = estrai_pdf(s, princ["url"], f"{PDF_DIR}/{nome}.pdf")
                if pdf:
                    o["pdf"] = pdf
                    o["testo"] = clean(testo)[:1500]
                    # testo integrale a parte: serve per la scheda di sintesi, l'app non lo carica
                    os.makedirs("data/ordinanze-testi", exist_ok=True)
                    with open(f"data/ordinanze-testi/{r['id']}.txt", "w", encoding="utf-8") as ft:
                        ft.write(testo)
            except Exception as e:
                print("Allegato non scaricato", r["id"], e)
        archivio[r["id"]] = o
        nuove.append(o)
        time.sleep(0.8)

    ordinate = sorted(archivio.values(), key=lambda o: (o.get("data") or "", o["id"]), reverse=True)
    db = {"meta": {"ultimo_controllo": adesso, "fonte": LIST_URL, "totale": len(ordinate)}, "ordinanze": ordinate}
    with open(DATA, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=1)
    print(f"Nuove: {len(nuove)}")

    app = os.environ.get("APP_URL", "").rstrip("/")
    if nuove and primo_giro:
        telegram(f"✅ <b>Monitor albo di Marsala attivo</b>\nHo archiviato {len(nuove)} ordinanze sulla circolazione attualmente in pubblicazione."
                 + (f"\n<a href=\"{app}/#/marsala\">Apri l'archivio</a>" if app else ""))
    elif nuove:
        for o in sorted(nuove, key=lambda o: o.get("data", ""))[-15:]:
            righe_msg = [f"🚦 <b>{html.escape(o['tipo'])} n. {html.escape(o['numero'] or '—')}</b> del {html.escape(o['data'][8:10] + '/' + o['data'][5:7] + '/' + o['data'][:4] if o['data'] else '—')}",
                         html.escape(o["oggetto"][:600])]
            if o.get("pubblicazione"):
                righe_msg.append(f"<i>In pubblicazione {html.escape(o['pubblicazione'])}</i>")
            link = f"{app}/{o['pdf']}" if app and o.get("pdf") else o["url"]
            righe_msg.append(f"<a href=\"{html.escape(link)}\">Apri il documento</a>")
            telegram("\n".join(righe_msg))
        if len(nuove) > 15:
            telegram(f"…e altre {len(nuove) - 15} ordinanze. Le trovi tutte nell'app.")


if __name__ == "__main__":
    sys.exit(main())
