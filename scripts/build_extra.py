#!/usr/bin/env python3
"""Estrae da Normattiva le norme di circolazione che stanno fuori dal Codice.

Per ora: legge 27 dicembre 2019, n. 160, art. 1, commi 75 e seguenti (monopattini elettrici).
Uso: python3 scripts/build_extra.py l160_akn.xml 2026-12-09  ->  data/altre-norme.json
"""
import json, re, sys
from lxml import etree

NS = {"a": "http://docs.oasis-open.org/legaldocml/ns/akn/3.0"}
ORD = r"(?:bis|ter|quater|quinquies|sexies|septies|octies|novies|decies|undecies|duodecies|terdecies|quaterdecies|quinquiesdecies|sexiesdecies|septiesdecies|duodevicies|undevicies|vicies)"
SUB = r"(?:\s(?:semel|bis|ter|quater|quinquies|sexies|septies|octies|novies))?"
START = re.compile(rf"(?:(?<=^)|(?<=\s)|(?<=\"))(75(?:-{ORD}{SUB})?)\.\s")


def clean(s):
    s = s.replace(" ", " ").replace("((...))", "").replace("((", "").replace("))", "")
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"(?:\s\(\d{1,3}\))+(?=\s|$)", "", s)
    return s.strip()


def main(src, vigenza):
    tree = etree.parse(src)
    testo = []
    for p in tree.iter("{%s}paragraph" % NS["a"]):
        t = clean(" ".join(p.itertext()))
        if re.match(r"^75[.\-]", t):
            testo.append(t)
        elif testo:
            break
    blob = " ".join(testo)
    starts, visti = [], set()
    for m in START.finditer(blob):
        prima = blob[max(0, m.start() - 12):m.start()]
        if re.search(r"(?:comm[ai]|al|ai|del|dei|e|a|da)\s$", prima) or m.group(1) in visti:
            continue  # rimando a un altro comma, non inizio di comma
        visti.add(m.group(1))
        starts.append(m)
    commi = []
    for i, m in enumerate(starts):
        fine = starts[i + 1].start() if i + 1 < len(starts) else len(blob)
        n = m.group(1).replace(" ", "-")
        t = blob[m.end():fine].strip().rstrip('"').strip()
        # elenchi a), b), c) su righe separate
        t = re.sub(r"\s(?=[a-z]\)\s)", "\n", t) if re.search(r":\s[a-z]\)\s", t) else t
        if commi and commi[-1]["n"] == n:
            continue
        commi.append({"n": n, "t": t})
    if len(commi) < 15:
        sys.exit(f"Estrazione sospetta: solo {len(commi)} commi")
    out = {
        "meta": {"vigenza": vigenza, "fonte": "Normattiva"},
        "norme": {
            "L160": {
                "n": "L160",
                "sigla": "L. 160/2019, art. 1",
                "r": "Monopattini elettrici (legge 27 dicembre 2019, n. 160, art. 1, commi 75 e seguenti)",
                "c": commi,
            }
        },
    }
    json.dump(out, open("data/altre-norme.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"L. 160/2019: {len(commi)} commi ({commi[0]['n']} … {commi[-1]['n']})")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "")
