#!/usr/bin/env python3
"""Scarica da OpenStreetMap (Overpass) le strade e le piazze con nome del Comune di Marsala.
Output: scripts/strade-marsala.json  {nome: {"tipo": "linea"|"area"|"punto", "seg": [[[lat,lon],...], ...]}}
Serve solo per costruire le mappe delle ordinanze: l'app non lo carica.
Dati © OpenStreetMap contributors (ODbL).
"""
import json, sys, time, urllib.parse, urllib.request

QUERY = """
[out:json][timeout:180];
area["boundary"="administrative"]["admin_level"="8"]["name"="Marsala"]->.m;
(
  way["highway"]["name"](area.m);
  way["highway"]["ref"~"^S[SP]"](area.m);
  way["place"="square"]["name"](area.m);
  relation["place"="square"]["name"](area.m);
  node["place"="square"]["name"](area.m);
  way["highway"="pedestrian"]["area"="yes"]["name"](area.m);
);
out geom;
"""
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def fetch():
    data = urllib.parse.urlencode({"data": QUERY}).encode()
    for url in SERVERS:
        for _ in range(2):
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": "cds-tascabile (mappe ordinanze, uso personale)"})
                return json.load(urllib.request.urlopen(req, timeout=240))
            except Exception as e:
                print("Overpass non disponibile:", url, e, file=sys.stderr)
                time.sleep(20)
    sys.exit("Impossibile scaricare i dati OSM")


def main():
    js = fetch()
    out = {}
    for el in js["elements"]:
        name = el.get("tags", {}).get("name") or el.get("tags", {}).get("ref")
        if not name:
            continue
        tags = el["tags"]
        area = tags.get("place") == "square" or tags.get("area") == "yes"
        if el["type"] == "node":
            seg = [[round(el["lat"], 5), round(el["lon"], 5)]]
            tipo = "punto"
        elif el["type"] == "way":
            seg = [[round(p["lat"], 5), round(p["lon"], 5)] for p in el.get("geometry", [])]
            tipo = "area" if area else "linea"
        else:  # relation: prende i membri outer
            for m in el.get("members", []):
                if m.get("geometry"):
                    s2 = [[round(p["lat"], 5), round(p["lon"], 5)] for p in m["geometry"]]
                    out.setdefault(name, {"tipo": "area", "seg": []})["seg"].append(s2)
            continue
        if len(seg) == 0:
            continue
        e = out.setdefault(name, {"tipo": tipo, "seg": []})
        if tipo == "area":
            e["tipo"] = "area"
        e["seg"].append(seg)
        # strade statali e provinciali anche per sigla: "SS115", "SP21"
        ref = tags.get("ref", "").replace(" ", "").upper()
        if ref.startswith(("SS", "SP")) and tipo == "linea":
            out.setdefault(ref, {"tipo": "linea", "seg": []})["seg"].append(seg)
    json.dump(out, open("scripts/strade-marsala.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out)} nomi di strade e piazze")


if __name__ == "__main__":
    main()
