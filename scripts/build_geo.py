#!/usr/bin/env python3
"""Costruisce data/ordinanze-geo.json: i tracciati sulla mappa delle strade citate nelle schede di sintesi.

Legge data/ordinanze-sintesi.json e scripts/strade-marsala.json (OpenStreetMap).
Per ogni luogo di ogni misura cerca la strada per nome e, se è indicato un tratto
("da" / "a" con nomi di strade che la incrociano), ritaglia solo quella parte.
"""
import difflib, json, math, re, unicodedata

ABBR = [(r"\bp\.?\s?zz?a\b\.?", "piazza"), (r"\bp\.?za\b\.?", "piazza"), (r"\bv\.?\s?le\b\.?", "viale"), (r"\bc\.?\s?so\b\.?", "corso"),
        (r"\bc/da\b|\bc\.?\s?da\b\.?", "contrada"), (r"\bl\.?\s?go\b\.?", "largo"), (r"\bs\.?\s?s\.?\b", "strada statale"),
        (r"\bs\.\s", "san "), (r"\bvic\.?\b", "vicolo")]
TIPI = r"^(via|viale|vicolo|piazza|piazzale|largo|corso|lungomare|contrada|strada|traversa|cortile|salita|discesa|baglio|rotatoria|banchina|molo|lungo)\b"


ROMANI = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10, "xi": 11, "xii": 12, "xiii": 13, "xiv": 14, "xv": 15, "xvi": 16, "xvii": 17, "xviii": 18, "xix": 19, "xx": 20, "xxi": 21, "xxii": 22, "xxiii": 23, "xxiv": 24, "xxv": 25, "xxvi": 26, "xxvii": 27, "xxviii": 28, "xxix": 29, "xxx": 30, "xxxi": 31}
PAROLE = {"uno": 1, "primo": 1, "due": 2, "tre": 3, "quattro": 4, "cinque": 5, "sei": 6, "sette": 7, "otto": 8, "nove": 9, "dieci": 10, "undici": 11, "dodici": 12, "tredici": 13, "quattordici": 14, "quindici": 15, "sedici": 16, "diciassette": 17, "diciotto": 18, "diciannove": 19, "venti": 20, "ventuno": 21, "ventidue": 22, "ventitre": 23, "ventiquattro": 24, "venticinque": 25, "ventisei": 26, "ventisette": 27, "ventotto": 28, "ventinove": 29, "trenta": 30, "trentuno": 31}
MESI = r"(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)"


def numeri(s):
    # "via xi maggio" / "via undici maggio" -> "via 11 maggio" (solo davanti ai mesi, per non toccare i nomi)
    def r(m):
        w = m.group(1)
        n = ROMANI.get(w) or PAROLE.get(w)
        return f"{n} {m.group(2)}" if n else m.group(0)
    return re.sub(r"\b([a-z]+|\d+)\s+" + MESI + r"\b", r, s)


def norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    for a, b in ABBR:
        s = re.sub(a, b, s)
    s = re.sub(r"[’'`\".,;:()\-–/]", " ", s)
    s = re.sub(r"\bs\s?s\s?(\d+)", r"ss\1", s)
    s = re.sub(r"\bs\s?p\s?(\d+)", r"sp\1", s)
    return numeri(re.sub(r"\s+", " ", s).strip())


def senza_tipo(s):
    return re.sub(TIPI, "", s).strip()


class Strade:
    def __init__(self, data):
        data = dict(data)
        unione = {}
        for nome, e in list(data.items()):
            if " / " in nome:
                for parte in nome.split(" / "):
                    u = unione.setdefault(parte.strip(), {"tipo": "linea", "seg": []})
                    u["seg"].extend(e["seg"])
        for k, v in unione.items():
            if k in data:
                data[k] = {"tipo": data[k]["tipo"], "seg": data[k]["seg"] + v["seg"]}
            else:
                data[k] = v
        self.data = data
        self.idx = {}
        for nome in data:
            self.idx.setdefault(norm(nome), nome)
        self.nt = {}
        for k, nome in self.idx.items():
            self.nt.setdefault(senza_tipo(k), []).append(nome)

    def trova(self, nome):
        n = norm(nome)
        if n in self.idx:
            return self.idx[n]
        st = senza_tipo(n)
        if st in self.nt and len(self.nt[st]) == 1:
            return self.nt[st][0]
        # cognome/parola principale: "via isgro" -> "via calogero isgro"
        cand = [k for k in self.idx if k.split(" ")[0] == n.split(" ")[0] and senza_tipo(k).endswith(st) and st]
        if len(cand) == 1:
            return self.idx[cand[0]]
        # iniziali puntate: "via g bruno" -> "via giordano bruno"
        tn = n.split(" ")
        if any(len(w) == 1 for w in tn[1:]):
            def ok(k):
                tk = k.split(" ")
                if tk[0] != tn[0] or tk[-1] != tn[-1] or len(tk) != len(tn):
                    return False
                return all(w == x or (len(w) == 1 and x.startswith(w)) for w, x in zip(tn, tk))
            cand = [k for k in self.idx if ok(k)]
            if len(cand) == 1:
                return self.idx[cand[0]]
        m = difflib.get_close_matches(n, list(self.idx), n=1, cutoff=0.86)
        return self.idx[m[0]] if m else None


def dist(a, b):
    dy = (a[0] - b[0]) * 111320
    dx = (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def punto_vicino(seg_strada, seg_altra):
    best = (1e18, None)
    for s in seg_strada:
        for p in s:
            for s2 in seg_altra:
                for q in s2[:: max(1, len(s2) // 60)]:
                    d = dist(p, q)
                    if d < best[0]:
                        best = (d, p)
    return best


def ritaglia(segs, A, B):
    """Tiene le parti della strada comprese tra i punti A e B (proiezione sul segmento AB)."""
    ay, ax = A
    by, bx = B
    L2 = (by - ay) ** 2 + (bx - ax) ** 2 or 1e-12
    out = []
    dens = []
    for s in segs:
        d = [s[0]]
        for q in s[1:]:
            pr = d[-1]
            n = max(1, int(dist(pr, q) // 8))
            for i in range(1, n + 1):
                d.append([pr[0] + (q[0] - pr[0]) * i / n, pr[1] + (q[1] - pr[1]) * i / n])
        dens.append(d)
    segs = dens
    for s in segs:
        run = []
        for p in s:
            t = ((p[0] - ay) * (by - ay) + (p[1] - ax) * (bx - ax)) / L2
            proj = (ay + t * (by - ay), ax + t * (bx - ax))
            if 0.0 <= t <= 1.0 and dist(p, proj) < 250:
                run.append(p)
            elif len(run) > 1:
                out.append(run); run = []
            else:
                run = []
        if len(run) > 1:
            out.append(run)
    return out


def geo_di(schede, strade, non_trovati):
    """Per ogni scheda (sintesi di ordinanza o regola permanente) calcola i tracciati delle misure."""
    geo = {}
    for oid, s in schede.items():
        feats = []
        for mi, mis in enumerate(s.get("misure", [])):
            for lu in mis.get("luoghi", []):
                if lu.get("solo_elenco"):
                    continue  # luogo indicato solo a testo (es. "presso il civico 32"): non si disegna
                nome = strade.trova(lu["strada"])
                f = {"m": mi, "nome": lu["strada"], "trovato": bool(nome)}
                if not nome:
                    non_trovati.append(f"{oid}: {lu['strada']}")
                    feats.append(f); continue
                e = strade.data[nome]
                segs = e["seg"]
                f["tipo"] = e["tipo"]
                if lu.get("incrocio"):
                    # punto preciso: incrocio tra la strada e un'altra (varchi, stalli)
                    nx = strade.trova(lu["incrocio"])
                    d, P = punto_vicino(segs, strade.data[nx]["seg"]) if nx else (1e18, None)
                    if P and d < 80:
                        f["coords"] = [[P]]; f["tipo"] = "punto"
                    else:
                        f["trovato"] = False
                        non_trovati.append(f"{oid}: {lu['strada']} x {lu['incrocio']}")
                    feats.append(f); continue
                if lu.get("civici"):
                    # tratto indicato solo con i numeri civici: si disegna la via intera, tratteggiata
                    f["tratto_non_trovato"] = True
                if lu.get("da") and lu.get("a") and e["tipo"] == "linea":
                    na, nb = strade.trova(lu["da"]), strade.trova(lu["a"])
                    if na and nb:
                        da, A = punto_vicino(segs, strade.data[na]["seg"])
                        db, B = punto_vicino(segs, strade.data[nb]["seg"])
                        if A and B and da < 120 and db < 120 and A != B:
                            cut = ritaglia(segs, A, B)
                            if cut:
                                segs = cut; f["tratto"] = True
                    if not f.get("tratto"):
                        f["tratto_non_trovato"] = True
                f["coords"] = segs
                feats.append(f)
        geo[oid] = feats
    return geo


def main():
    try:
        strade = Strade(json.load(open("scripts/strade-marsala.json", encoding="utf-8")))
    except FileNotFoundError:
        print("Mappa strade assente: esegui prima scripts/build_strade.py")
        return
    for src, dst, chiave in [("data/ordinanze-sintesi.json", "data/ordinanze-geo.json", "sintesi"),
                             ("data/regole-marsala.json", "data/regole-geo.json", "regole")]:
        try:
            schede = json.load(open(src, encoding="utf-8"))[chiave]
        except FileNotFoundError:
            continue
        non_trovati = []
        geo = geo_di(schede, strade, non_trovati)
        json.dump(geo, open(dst, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        print(f"{dst}: {len(geo)} schede; luoghi non trovati: {len(non_trovati)}")
        for n in non_trovati:
            print("  non trovato:", n)


if __name__ == "__main__":
    main()
