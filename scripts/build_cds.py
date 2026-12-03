#!/usr/bin/env python3
"""Converte l'export Akoma Ntoso di Normattiva (D.Lgs. 285/1992) in data/cds.json.

Uso:  python3 scripts/build_cds.py cds_akn.xml 2026-12-03
L'XML si scarica da:
https://www.normattiva.it/do/atto/caricaAKN?dataGU=19920518&codiceRedaz=092G0306&dataVigenza=AAAAMMGG
"""
import json, re, sys
from lxml import etree

NS = {"a": "http://docs.oasis-open.org/legaldocml/ns/akn/3.0"}
A = "{%s}" % NS["a"]


def clean(s):
    s = s.replace(" ", " ")
    s = s.replace("((...))", "").replace("((", "").replace("))", "")
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    # rimandi alle note di aggiornamento di Normattiva: "... testo. (19) (29)"
    s = re.sub(r"(?:[ \t]*\(\d{1,3}\))+(?=[ \t]*(?:\n|$))", "", s)
    return s.strip()


def text_of(el):
    return clean("".join(el.itertext()))


def local(el):
    return etree.QName(el).localname


def render_block(el, out):
    """Appiattisce paragraph/list/point in righe di testo leggibili."""
    tag = local(el)
    if tag in ("num", "heading"):
        return
    if tag == "point":
        num = el.find("a:num", NS)
        n = text_of(num) if num is not None else ""
        body = []
        for c in el:
            if local(c) != "num":
                render_block(c, body)
        txt = " ".join(b for b in body if b)
        out.append((n + " " + txt).strip())
        return
    if tag in ("p", "intro", "wrapUp"):
        t = text_of(el)
        if t:
            out.append(t)
        return
    if tag in ("content", "list", "paragraph", "blockList", "item", "subparagraph"):
        if tag == "content" and not len(el):
            t = text_of(el)
            if t:
                out.append(t)
            return
        for c in el:
            render_block(c, out)
        return
    t = text_of(el)
    if t:
        out.append(t)


def roman_heading(h):
    """Estrae Titolo/Capo/Sezione dall'heading di un chapter."""
    h = clean(h).replace("\n", " ")
    parts = {}
    for key in ("TITOLO", "Capo", "Sezione"):
        m = re.search(key + r"\s+([IVXL]+(?:-bis)?)\s+(.*?)(?=(?:TITOLO|Capo|Sezione)\s+[IVXL]+\b|$)", h, re.I)
        if m:
            parts[key.lower()] = (m.group(1).upper(), m.group(2).strip().rstrip("."))
    return parts


def main(src, vigenza):
    tree = etree.parse(src)
    body = tree.find(".//a:body", NS)
    articoli, ordine, struttura = {}, [], []
    cur = {"titolo": None, "capo": None, "sezione": None}

    for chap in body.findall("a:chapter", NS):
        h = chap.find("a:heading", NS)
        parts = roman_heading(text_of(h) if h is not None else "")
        if "titolo" in parts:
            cur = {"titolo": parts["titolo"], "capo": None, "sezione": None}
        if "capo" in parts:
            cur["capo"] = parts["capo"]
            cur["sezione"] = None
        if "sezione" in parts:
            cur["sezione"] = parts["sezione"]
        node = {
            "titolo": cur["titolo"], "capo": cur["capo"], "sezione": cur["sezione"],
            "articoli": [],
        }
        for art in chap.iter(A + "article"):
            eid = art.get("eId")  # art_9-bis
            num = eid.replace("art_", "")
            head = art.find("a:heading", NS)
            rubrica = text_of(head) if head is not None else ""
            commi = []
            paras = art.findall("a:paragraph", NS)
            if not paras:
                lines = []
                for c in art:
                    render_block(c, lines)
                commi.append({"n": "", "t": "\n".join(lines)})
            for p in paras:
                if p.find("a:num", NS) is None and re.match(r"^\W*(-{3,}|AGGIORNAMENTO)", text_of(p)):
                    continue
                pn = p.find("a:num", NS)
                n = text_of(pn).rstrip(".") if pn is not None else ""
                lines = []
                for c in p:
                    render_block(c, lines)
                t = "\n".join(lines)
                if not n:
                    # commi riscritti: il numero è dentro il testo "((1. Quando ...))"
                    m = re.match(r"^\s*(\d{1,3}(?:[-\s]?(?:bis|ter|quater|quinquies|sexies|septies|octies|novies|decies|undecies|duodecies|terdecies))?(?:\.\d+)?)\.\s+", t)
                    if m:
                        n = m.group(1).replace(" ", "-")
                        t = t[m.end():]
                if not n:
                    if not t.strip() or re.fullmatch(r"\(?\d{1,3}\)?", t.strip()):
                        continue  # paragrafi vuoti o solo rimandi a note
                    if commi and re.match(r"^[a-z](?:-[a-z]+)?\)\s", t):
                        commi[-1]["t"] += "\n" + t  # lettere staccate dal comma precedente
                        continue
                commi.append({"n": n, "t": t})
            articoli[num] = {"n": num, "r": rubrica, "c": commi}
            ordine.append(num)
            node["articoli"].append(num)
        struttura.append(node)

    # Tabella dei punteggi (allegato all'art. 126-bis)
    att = body.getparent().find(".//a:attachment", NS) if body.getparent() is not None else None
    if att is None:
        att = tree.find(".//a:attachment", NS)
    if att is not None:
        t = clean(" ".join(att.itertext()).replace("\n", " "))
        t = re.sub(r"\s+", " ", t)
        t = re.sub(r"^.*?Norma violata Punti\s*", "", t)
        t = re.sub(r"\s(Art\.\s?\d)", r"\n\n\1", t)
        t = re.sub(r"\s((?:Comma|Commi|comma)\s)", r"\n\1", t)
        t = re.sub(r"\s(Per le patenti rilasciate)", r"\n\n\1", t)
        num = "tabella-punti"
        articoli[num] = {"n": num, "r": "Tabella dei punteggi (decurtazione punti patente, art. 126-bis)", "c": [{"n": "", "t": t.strip()}]}
        ordine.append(num)
        struttura.append({"titolo": ["ALL.", "Allegati"], "capo": None, "sezione": None, "articoli": [num]})

    out = {
        "meta": {
            "atto": "D.Lgs. 30 aprile 1992, n. 285 - Nuovo codice della strada",
            "fonte": "Normattiva (export Akoma Ntoso)",
            "vigenza": vigenza,
        },
        "struttura": struttura,
        "ordine": ordine,
        "articoli": articoli,
    }
    with open("data/cds.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(ordine)} articoli, {sum(len(a['c']) for a in articoli.values())} commi")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "")
