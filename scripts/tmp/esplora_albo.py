#!/usr/bin/env python3
"""Esplorazione una tantum dell'archivio dell'albo (papca-g) per le regole permanenti."""
import os, sys, re, json, requests
sys.path.insert(0, "scripts")
import albo_marsala as A
from bs4 import BeautifulSoup
os.makedirs("out", exist_ok=True)
s = requests.Session()
H = A.HOST
for nome, url in [("g_home", H + "/web/trasparenza/papca-g"),
                  ("g_disp", H + "/web/trasparenza/papca-g/-/papca/display/8182812?p_p_state=pop_up"),
                  ("ap_disp", H + "/web/trasparenza/papca-ap/-/papca/display/8182812?p_p_state=pop_up")]:
    try:
        r = s.get(url, headers=A.UA, timeout=60)
        open(f"out/{nome}.html", "w").write(r.text)
        print(nome, r.status_code, len(r.text), r.url)
    except Exception as e:
        print(nome, "ERR", e)
# iframe / form nella pagina archivio
soup = BeautifulSoup(open("out/g_home.html").read(), "html.parser")
for f in soup.select("iframe"): print("IFRAME", f.get("src"))
for f in soup.select("form"): print("FORM", f.get("action"), [i.get("name") for i in f.select("input,select")][:40])
# dettaglio 8182812 con il parser esistente, provando i due percorsi
for base in ("papca-g", "papca-ap"):
    A.DETAIL_URL = H + f"/web/trasparenza/{base}/-/papca/display/{{id}}"
    try:
        campi, all_ = A.dettaglio(s, "8182812")
        print(base, json.dumps(campi, ensure_ascii=False)[:600]); print(all_)
        for k, a in enumerate(all_):
            if a["url"]:
                p, t = A.estrai_pdf(s, a["url"], f"out/8182812_{k}.pdf")
                if t: open(f"out/8182812_{k}.txt", "w").write(t)
        if all_: break
    except Exception as e:
        print(base, "ERR", e)
