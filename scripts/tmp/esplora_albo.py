#!/usr/bin/env python3
"""Esplorazione una tantum dell'archivio dell'albo (papca-g): cerca le ordinanze permanenti
(ZTL, aree pedonali, sosta a pagamento...) e ne salva testi in out/ (spinti sul ramo 'esplora')."""
import os, sys, re, json, time, requests
sys.path.insert(0, "scripts")
import albo_marsala as A
from bs4 import BeautifulSoup
os.makedirs("out/testi", exist_ok=True)
H = A.HOST
P = "_jcitygovalbopubblicazioni_WAR_jcitygovalbiportlet_"
BASE = H + "/web/trasparenza/papca-g"
s = requests.Session()

def get(url, **kw):
    for t in range(4):
        try:
            return s.get(url, headers=A.UA, timeout=90, **kw)
        except Exception as e:
            print("retry", e); time.sleep(10)
    raise SystemExit("sito irraggiungibile")

home = get(BASE)
soup = BeautifulSoup(home.text, "html.parser")
form = soup.select("form")[0]
campi = {i.get("name"): (i.get("value") or "") for i in form.select("input,select") if i.get("name")}
json.dump(campi, open("out/form.json", "w"), indent=1)
action = form.get("action")

def cerca(chiave):
    d = dict(campi); d[P + "oggetto"] = chiave
    for k in list(d):
        if k.endswith("annoRegistrazioneDa") or k.endswith("dataPubblicazioneDa") or k.endswith("dataPubblicazioneA"): d[k] = ""
    r = None
    for t in range(4):
        try:
            r = s.post(action, data=d, headers=A.UA, timeout=90); break
        except Exception as e:
            print("retry", e); time.sleep(10)
    righe, visti, pagina = [], set(), r.text
    open(f"out/ricerca_{re.sub('[^a-z]','_',chiave.lower())}.html", "w").write(pagina[:400000])
    for _ in range(30):
        sp = BeautifulSoup(pagina, "html.parser"); nuove = 0
        for tr in sp.select("tr[data-id]"):
            i = tr["data-id"]
            if i in visti: continue
            visti.add(i); nuove += 1
            righe.append({"id": i, "q": chiave, "riga": A.clean(tr.get_text(" "))[:400]})
        if not nuove: break
        nxt = BASE + "?p_p_id=jcitygovalbopubblicazioni_WAR_jcitygovalbiportlet&p_p_lifecycle=0&p_p_state=normal&p_p_mode=view&" + P + "action=mostraLista&" + P + "paginationAction=NEXT"
        time.sleep(0.6); pagina = get(nxt).text
    return righe

tutte = {}
for q in ["ZTL", "TRAFFICO LIMITATO", "PEDONALE", "PEDONALIZZ", "SOSTA A PAGAMENTO", "STRISCE BLU", "PARCHEGGI A PAGAMENTO",
          "DISCO ORARIO", "VARCHI", "ZONA 30", "LIMITE DI VELOCITA", "SENSO UNICO", "MEZZI PESANTI", "CARICO E SCARICO"]:
    try:
        rr = cerca(q)
    except SystemExit:
        raise
    except Exception as e:
        print(q, "ERR", e); continue
    print(q, len(rr))
    for r in rr: tutte.setdefault(r["id"], r)
json.dump(list(tutte.values()), open("out/risultati.json", "w"), ensure_ascii=False, indent=1)

# dettagli + testi (solo quelle che sembrano ordinanze di viabilità)
A.DETAIL_URL = BASE + "/-/papca/display/{id}"
n = 0
for i, r in tutte.items():
    if not re.search(r"ORDINANZ|DETERMIN|DELIBER", r["riga"], re.I): continue
    try:
        campi_d, all_ = A.dettaglio(s, i)
    except Exception as e:
        print(i, "ERR", e); continue
    if not all_:
        open(f"out/det_{i}.html", "w").write(get(A.DETAIL_URL.format(id=i) + "?p_p_state=pop_up").text)
    r["campi"] = campi_d
    for k, a in enumerate(all_[:3]):
        if not a["url"]: continue
        try:
            p, t = A.estrai_pdf(s, a["url"], f"/tmp/{i}_{k}.pdf")
        except Exception as e:
            print(i, k, "pdf ERR", e); continue
        if t: open(f"out/testi/{i}_{k}.txt", "w").write(t); n += 1
    time.sleep(0.4)
json.dump(list(tutte.values()), open("out/risultati.json", "w"), ensure_ascii=False, indent=1)
print("testi", n)
