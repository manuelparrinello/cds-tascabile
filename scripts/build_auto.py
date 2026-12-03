#!/usr/bin/env python3
"""Genera data/auto.json: una scheda per ogni violazione prevista dal testo vigente del CdS.

Per ogni comma che contiene una sanzione (amministrativa o penale) individua:
- le norme di precetto richiamate ("comma 1, lettere a), b)...", "presente articolo", ecc.)
- gli importi (con le varianti per categoria di veicolo)
- i punti dalla tabella allegata all'art. 126-bis
- le sanzioni accessorie e se è ammessa la riduzione del 30% (art. 202)
Ogni lettera richiamata diventa una circostanza separata.
Uso: python3 scripts/build_auto.py  (legge data/cds.json)
"""
import json, re

SUFF = r"(?:bis|ter|quater|quinquies|sexies|septies|octies|novies|decies|undecies|duodecies)"
NUM = rf"\d{{1,3}}(?:[.]\d)?(?:-{SUFF})?"
EUR = r"(?:€|euro)\s?([\d.]+(?:,\d{1,2})?)"
PAIR = re.compile(rf"da\s+{EUR}\s+ad?\s+{EUR}", re.I)
PAIR_PEN = re.compile(r"da\s+([\d.]+(?:,\d{1,2})?)\s+euro\s+a\s+([\d.]+(?:,\d{1,2})?)\s+euro", re.I)
PENALE = re.compile(r"\b(punit[oa]\b[^.;]{0,80}?(?:ammenda|arresto|reclusione|pene)|reclusione da|arresto (?:fino|da))", re.I)
ACC = re.compile(r"sospensione della patente|fermo amministrativo|confisca|ritiro (?:della|del|dei)|revoca della patente|rimozione|sequestro|sospensione della carta|sospensione dalla circolazione|blocco del veicolo", re.I)
RECID = re.compile(r"biennio|recidiv|due volte|ulteriore violazione|reiterat", re.I)


def eur(s):
    return float(s.replace(".", "").replace(",", "."))


def sentences(t):
    t = t.replace("\n", " ")
    return [s.strip() for s in re.split(r"(?<=[.;])\s+(?=[A-Z«(])", t) if s.strip()]


def letters_of(text):
    """Mappa lettera -> testo, per le righe 'a) ...' di un comma."""
    out, intro, cur = {}, [], None
    for line in text.split("\n"):
        m = re.match(rf"^([a-z](?:-{SUFF})?)\)\s+(.*)", line)
        if m:
            cur = m.group(1)
            out[cur] = m.group(2).strip().rstrip(";").strip()
        elif cur and re.match(r"^\d{1,2}(?:-\w+)?\)\s", line):
            out[cur] += "\n" + line.strip().rstrip(";")
        elif not out:
            intro.append(line)
    return out, " ".join(intro).strip()


def first_sentence(t, n=170):
    s = sentences(t)
    s = s[0] if s else t
    return (s[:n].rsplit(" ", 1)[0] + "…") if len(s) > n else s


def parse_refs(sent):
    """Riferimenti a commi/lettere nello stesso articolo dentro una frase sanzionatoria."""
    refs = []
    # "commi 1, 2 e 3" / "comma 1, lettere a), b) e c)" / "comma 2, lettera g)"
    for m in re.finditer(rf"\bcomm[ai]\s+((?:{NUM})(?:\s*(?:,|e)\s*{NUM})*)((?:\s*,?\s*letter[ae]\s+(?:[a-z](?:-{SUFF})?\)(?:\s*,\s*|\s+e\s+|\s+ed\s+)?)+)?)", sent):
        before = sent[max(0, m.start() - 40):m.start()]
        after = sent[m.end():m.end() + 45]
        # esclude rimandi ad altri articoli/atti ("dell'articolo 9, comma 2", "comma 1 dell'articolo 6")
        if re.search(r"articol[oi]\s+\d+(?:-\w+)?\s*,?\s*$", before) or re.match(r"\s*,?\s*(?:dell'|del |della )(?:articolo|art\.|decreto|legge|regolamento)", after):
            continue
        nums = re.findall(NUM, m.group(1))
        lett = re.findall(rf"([a-z](?:-{SUFF})?)\)", m.group(2) or "")
        for i, n in enumerate(nums):
            refs.append((n, lett if (lett and i == len(nums) - 1) else []))
    for m in re.finditer(rf"\blettera\s+([a-z](?:-{SUFF})?)\)\s+del\s+comma\s+({NUM})", sent):
        refs.append((m.group(2), [m.group(1)]))
    return refs


def parse_tabella(t):
    """Tabella punti: {(art, comma): [(punti, qualificazione)]}."""
    out, art = {}, None
    for line in t.split("\n"):
        line = line.strip()
        m = re.match(r"^Art\.\s?(\d+(?:-\w+)?)\s*(.*)$", line)
        if m:
            art = m.group(1)
            line = m.group(2).strip()
            if not line:
                continue
        if not art or not re.match(r"^(?:Comma|Commi|comma)", line):
            continue
        m = re.match(r"^(?:Comma|Commi|comma)\s+(.+?)\s+-?(\d{1,2})$", line)
        if not m:
            continue
        spec, pts = m.group(1), int(m.group(2))
        nums = re.findall(rf"^\s*((?:{NUM})(?:\s*(?:,|e)\s*{NUM})*)", spec)
        commi = re.findall(NUM, nums[0]) if nums else []
        qual = spec[len(nums[0]):].strip(" ,") if nums else spec
        for c in commi:
            out.setdefault((art, c), []).append((pts, qual))
    return out


def punti_for(tab, art, comma, lett, ref_comma):
    rows = tab.get((art, comma), [])
    if not rows:
        return None, None
    good = []
    for pts, q in rows:
        if not q:
            good.append((pts, ""))
            continue
        ql = re.findall(rf"([a-z](?:-{SUFF})?)\)", q)
        if "letter" in q and ql:
            if lett and lett in ql:
                good.append((pts, ""))
            continue
        mrif = re.search(rf"con riferimento a(?:i|l) comm[ai]\s+((?:{NUM})(?:\s*(?:,|e)\s*{NUM})*)", q)
        if mrif:
            if ref_comma and ref_comma in re.findall(NUM, mrif.group(1)):
                good.append((pts, ""))
            continue
        good.append((pts, q))
    if not good:
        return None, None
    if len(good) == 1:
        return good[0][0], good[0][1] or None
    return good[0][0], "; ".join(f"{q or 'caso base'}: {p}" for p, q in good)


def main():
    cds = json.load(open("data/cds.json", encoding="utf-8"))
    A = cds["articoli"]
    tab = parse_tabella(A.get("tabella-punti", {"c": [{"t": ""}]})["c"][0]["t"])
    nott = set()
    try:
        t195 = next(x["t"] for x in A["195"]["c"] if x["n"] == "2-bis")
        nott = set(re.findall(r"\b(1[4-7]\d)\b", t195.split("sono aumentate")[0]))
    except Exception:
        pass

    schede, seen = [], set()
    for art in cds["ordine"]:
        if art == "tabella-punti":
            continue
        a = A[art]
        commi = {x["n"]: x["t"] for x in a["c"]}
        # unità di precetto già coperte da sanzioni specifiche (prima passata)
        coperti, sanzionatori = set(), set()
        for x in a["c"]:
            if x["n"] and PAIR.search(x["t"]) or PENALE.search(x["t"]):
                sanzionatori.add(x["n"])
            for z in sentences(x["t"]):
                if PAIR.search(z) or PENALE.search(z):
                    for rc, lett in parse_refs(z):
                        if lett:
                            for l in lett:
                                coperti.add((rc, l))
                        else:
                            coperti.add((rc, None))

        def unita_precetto():
            out = []
            for x in a["c"]:
                n0, t0 = x["n"], x["t"]
                if not n0 or n0 in sanzionatori or len(t0) < 30 or re.match(r"^\(?\s*(?:comma )?abrogat", t0, re.I):
                    continue
                lmap, intro = letters_of(t0)
                if not lmap and re.search(r"sanzion|proventi|sono destinati|competenze|con decreto del Ministro", t0, re.I) and not re.search(r"vietat|e' fatto obbligo|è fatto obbligo|devono|deve\b", t0):
                    continue
                if lmap:
                    potere = bool(re.search(r"\b(?:possono|può|puo')\b", intro))
                    for l, lt in lmap.items():
                        if (n0, l) in coperti or len(lt) < 9 or re.search(r"sanzion|abrogat", lt, re.I):
                            continue
                        head, *items = lt.split("\n")
                        pre = "Inosservanza dell'ordinanza che dispone di: " if potere else ""
                        if items:
                            for it in items:
                                mi = re.match(r"^(\d{1,2}(?:-\w+)?)\)\s+(.*)", it)
                                if mi:
                                    out.append({"c": n0, "lett": l, "num": mi.group(1), "titolo": pre + head.split(",")[0].rstrip(": ") + " " + mi.group(2), "intro": first_sentence(intro, 90) if intro else ""})
                        else:
                            out.append({"c": n0, "lett": l, "titolo": pre + lt, "intro": first_sentence(intro, 90) if intro else ""})
                elif (n0, None) not in coperti and not any(k[0] == n0 for k in coperti) and not re.search(r"abrogat", t0[:80], re.I):
                    out.append({"c": n0, "lett": None, "titolo": first_sentence(t0), "intro": ""})
            return out
        for x in a["c"]:
            n, t = x["n"], x["t"]
            if not n:
                continue
            sents = sentences(t)
            amm = [s for s in sents if PAIR.search(s) and re.search(r"sanzione amministrativa|soggett|punit", s, re.I)]
            pen = [s for s in sents if PENALE.search(s) and not PAIR.search(s) and not re.search(r"aumentat|quota pari|e' ridott", s)] if not amm else []
            if not amm and not pen:
                continue
            main_sents = [s for s in (amm or pen) if not RECID.search(s)] or (amm or pen)[:1]
            note_sents = [s for s in (amm or pen) if s not in main_sents]
            acc = [s for s in sents if ACC.search(s) and s not in (amm or pen)] + [s for s in (amm or pen) if ACC.search(s)]
            blocca30 = any(re.search(r"sospensione della patente|confisca", s, re.I) and not RECID.search(s) for s in acc)

            lmap_s, intro_s = letters_of(t)
            lett_sanz = {l: lt for l, lt in lmap_s.items() if PAIR.search(lt) or PAIR_PEN.search(lt) or re.search(r"ammenda|arresto", lt)}
            if len(lett_sanz) >= 2:
                mi = re.search(r"(?:Chiunque|Chi)\s+(.*?)\s*(?:e'|è)\s+(?:punit|soggett)", intro_s)
                base = (mi.group(1) if mi else a["r"].strip(" ()"))
                for l, lt in lett_sanz.items():
                    ss = sentences(lt)
                    pm = PAIR.search(lt) or PAIR_PEN.search(lt)
                    pen_l = bool(re.search(r"ammenda|arresto|reclusione", lt))
                    qual = re.search(r"qualora (.*?)(?:[.;]|$)", lt)
                    tit = base[0].upper() + base[1:] + " – " + re.sub(r"(?:sia stato accertato|venga accertato) un valore corrispondente ad un ", "", (qual.group(1) if qual else lt.split(",")[0]))
                    sch = {"id": re.sub(r"[^a-z0-9-]", "-", f"a-{art}-{n}-{l}".lower()), "auto": True, "art": art, "rubrica": a["r"].strip(),
                           "titolo": tit[:200], "intro": "", "norme": [{"art": art, "c": n, "lett": l, "ruolo": "sanzione"}], "sanzioneTesto": (intro_s + " " + l + ") " + lt).strip()}
                    acc_l = [z for z in ss if ACC.search(z)]
                    if acc_l:
                        sch["accTesto"] = acc_l
                    if pen_l:
                        sch["penale"] = ss[0][:300]
                    elif pm:
                        sch["importo"] = {"min": eur(pm.group(1)), "max": eur(pm.group(2))}
                        if any(re.search(r"sospensione della patente|confisca", z, re.I) for z in acc_l):
                            sch["importo"]["riducibile"] = False
                    pts, pnota = punti_for(tab, art, n, None, None)
                    if pts is not None:
                        sch["punti"] = pts
                    schede.append(sch)
                    seen.add((art, None, None, n, 0))
                continue
            idx_main = [sents.index(m) for m in main_sents]
            for si, s in enumerate(main_sents):
                i0 = idx_main[si]
                i1 = idx_main[si + 1] if si + 1 < len(idx_main) else len(sents)
                scope = sents[i0:i1]
                acc_s = [z for z in scope if ACC.search(z)] or ([z for z in acc if z not in main_sents] if len(main_sents) == 1 else [])
                blocca30 = any(re.search(r"sospensione della patente|confisca", z, re.I) and not RECID.search(z) for z in acc_s)
                ms = list(PAIR.finditer(s))
                pairs = []
                for k, m in enumerate(ms):
                    tail = s[m.end(): ms[k + 1].start() if k + 1 < len(ms) else m.end() + 90]
                    tail = re.split(r"[;.]|,\s*(?:e\s+)?(?:alla|il|la|e')\b", tail)[0]
                    pairs.append((eur(m.group(1)), eur(m.group(2)), tail))
                varianti, imp = [], None
                if pairs:
                    main = next((p for p in pairs if re.search(r"restanti|altri veicoli|autoveicoli", p[2], re.I)), pairs[0])
                    imp = {"min": main[0], "max": main[1]}
                    for p in pairs:
                        if p is main:
                            continue
                        q = re.sub(r"\s+e\s*$", "", p[2].strip(" ,"))
                        varianti.append(f"da € {p[0]:,.0f} a € {p[1]:,.0f}".replace(",", ".") + (f" {q}" if q else ""))
                    if blocca30:
                        imp["riducibile"] = False
                penale = None
                if pen and not amm:
                    penale = s[:300]
                    pp = PAIR_PEN.search(s)
                    if pp:
                        penale = s[:300]
                refs = parse_refs(s)
                cond = None
                mcond = re.match(r"^(?:\d+\.\s*)?(?:(?:Salvo|Fuori|Fermo|Ad esclusione|Fatto salvo)[^,]*,\s*)?(?:Chiunque,?|Chi)\s+(.*?)\s*(?:,\s*)?(?:e'|è|sono)\s+(?:soggett|punit)", s)
                if not mcond:
                    mcond = re.search(r"(?:^|,\s*)chiunque,?\s+(.*?)\s*(?:,\s*)?(?:e'|è)\s+(?:soggett|punit)", s, re.I)
                if not mcond:
                    m2 = re.match(r"^(?:\d+\.\s*)?((?:Il conducente|Il titolare|L'intestatario|Il proprietario|Il trasgressore|I conducenti)\b.*?)\s*(?:,\s*)?(?:e'|è|sono)\s+(?:soggett|punit)", s)
                    if m2:
                        cond = m2.group(1)
                if mcond:
                    cond = mcond.group(1).strip(" ,")
                prefisso = re.split(r"\s*,?\s*(?:e'|è|sono)\s+(?:soggett|punit)|\s*,?\s*si applica|\s*,?\s*la sanzione amministrativa", s)[0]
                prefisso = re.sub(r"^(?:\d+\.\s*)?(?:(?:Salvo|Fuori|Fermo|Ad esclusione|Fatto salvo)[^,]*,\s*)", "", prefisso).strip(" ,")
                circ = []
                if refs and not re.match(r"^(?:,\s*)?(?:viola|non osserva|non ottempera|non rispetta|contravviene)", cond or ""):
                    refs = []  # condotta descritta direttamente: i commi citati sono solo contesto
                if refs:
                    for rc, lett in refs:
                        if rc == n and not lett:
                            continue
                        prec = commi.get(rc)
                        if prec is None:
                            continue
                        if lett:
                            lmap, intro = letters_of(prec)
                            for l in lett:
                                lt = lmap.get(l)
                                if not lt:
                                    continue
                                circ.append({"c": rc, "lett": l, "titolo": lt, "intro": first_sentence(intro, 90) if intro else ""})
                        else:
                            circ.append({"c": rc, "lett": None, "titolo": first_sentence(prec), "intro": ""})
                if not circ:
                    if cond and not re.match(r"^(?:viola|non osserva)\s+(?:le|la|il|gli|i)?\s*(?:altr[ei]\s+)?(?:disposizion|norm|prescrizion|obbligh|divieti)", cond):
                        circ.append({"c": None, "lett": None, "titolo": cond[0].upper() + cond[1:], "intro": ""})
                    elif not cond and prefisso and len(prefisso) > 12 and not re.search(r"^(?:Chiunque viola|Le sanzioni)", prefisso):
                        circ.append({"c": None, "lett": None, "titolo": prefisso[0].upper() + prefisso[1:], "intro": ""})
                    else:
                        altre = "altre" in (cond or "")
                        circ.append({"c": None, "lett": None, "generico": True,
                                     "titolo": ("Altre violazioni dell'art. " if altre else "Violazione dell'art. ") + art + " – " + a["r"].strip(" ()"),
                                     "intro": ""})
                if len(circ) == 1 and circ[0].get("generico"):
                    unita = unita_precetto()
                    if 0 < len(unita) <= 45:
                        circ = circ + unita
                for ci in circ:
                    key = (art, ci["c"], ci["lett"], ci.get("num"), n, si)
                    if key in seen:
                        continue
                    seen.add(key)
                    pts, pnota = punti_for(tab, art, n, ci["lett"], ci["c"])
                    if pts is None and ci["c"] and (art, n) not in tab:
                        pts, pnota = punti_for(tab, art, ci["c"], ci["lett"], None)
                    norme = []
                    if ci["c"]:
                        nn = {"art": art, "c": ci["c"], "ruolo": "precetto"}
                        if ci["lett"]:
                            nn["lett"] = ci["lett"]
                        if ci.get("num"):
                            nn["num"] = ci["num"]
                        norme.append(nn)
                    norme.append({"art": art, "c": n, "ruolo": "sanzione" if not penale else "sanzione"})
                    tit = re.sub(r"(?:sia stato accertato|venga accertato) un valore corrispondente ad un ", "", ci["titolo"]).rstrip(";:. ")
                    if len(tit) > 190:
                        tit = tit[:190].rsplit(" ", 1)[0] + "…"
                    sid = "a-" + art + "-" + n + ("-" + ci["c"] if ci["c"] else "") + ("-" + ci["lett"] if ci["lett"] else "") + ("-" + ci["num"] if ci.get("num") else "") + (f"-{si}" if si else "")
                    if tit.startswith("Inosservanza dell'ordinanza che dispone di: "):
                        r = tit.split(": ", 1)[1]
                        tit = "Inosservanza dell'ordinanza che dispone di " + r[0].lower() + r[1:]
                    sch = {
                        "id": re.sub(r"[^a-z0-9.-]", "-", sid.lower()).replace(".", "_"),
                        "auto": True,
                        "art": art,
                        "rubrica": a["r"].strip(),
                        "titolo": tit[0].upper() + tit[1:],
                        "intro": ci["intro"],
                        "norme": norme,
                        "sanzioneTesto": s,
                    }
                    if imp:
                        sch["importo"] = dict(imp)
                    if varianti:
                        sch["varianti"] = varianti
                    if note_sents:
                        sch["noteTesto"] = note_sents
                    if acc_s:
                        sch["accTesto"] = acc_s
                    if penale:
                        sch["penale"] = penale
                    if pts is not None:
                        sch["punti"] = pts
                        if pnota:
                            sch["puntiNota"] = pnota
                    if art in nott and imp:
                        sch["notturno"] = True
                    schede.append(sch)

    json.dump({"meta": {"vigenza": cds["meta"].get("vigenza"), "totale": len(schede)}, "schede": schede},
              open("data/auto.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"{len(schede)} schede automatiche")


if __name__ == "__main__":
    main()
