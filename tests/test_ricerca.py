#!/usr/bin/env python3
"""Verifica la qualità della ricerca. Uso: python3 -m http.server 8765 &  poi  python3 tests/test_ricerca.py
Richiede: pip install playwright && playwright install chromium"""
import asyncio, json, sys
from playwright.async_api import async_playwright
T = json.load(open("tests/ricerca.json"))
JS = "q=>{const r=search(q); return [...(r.conc||[]).flatMap(k=>k.violazioni), ...(r.inf||[]).map(f=>f.id), ...(r.auto||[]).map(f=>f.id)].slice(0,6)}"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.goto("http://localhost:8765/index.html#/cerca"); await pg.wait_for_function("DATA.cds && DATA.auto.length")
        esito = True
        for set_ in ("taratura", "verifica"):
            ok = top3 = 0
            for q, exp in T[set_]:
                ids = await pg.evaluate(JS, q); ok += ids[:1] == [exp]; top3 += exp in ids[:3]
                if exp not in ids[:3]: print("  ✗", q, "→ atteso", exp, "trovati", ids[:3])
            n = len(T[set_]); print(f"{set_}: primo giusto {ok}/{n} · primi 3 {top3}/{n}")
            esito &= top3 / n >= 0.95
        await b.close()
        sys.exit(0 if esito else 1)
asyncio.run(main())
