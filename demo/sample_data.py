"""Build pages/<app>/sample.json, the data the demo apps run on in the browser.

Each app's workbook is imported into a real nori and its tables read back
over the API, so the sample data holds exactly what nori stores: the
detected column types, the normalized values and real row ids.
pages/shared/nori-sample.js serves it when an app runs on sample data.

Start a throwaway nori first, then run from the repo root:
  nori -addr :8099 -data /tmp/nori-sample -admin-pass sample1234 &
  NORI=http://localhost:8099 NORI_PASS=sample1234 python3 demo/sample_data.py
"""
import json
import os
import urllib.request
import uuid

NORI = os.environ.get("NORI", "http://localhost:8099")
USER = os.environ.get("NORI_USER", "admin")
PASS = os.environ["NORI_PASS"]
APPS = ["clinic", "factory", "cafe"]


def req(method, path, body=None, token=None, ctype="application/json"):
    headers = {"Content-Type": ctype} if body is not None else {}
    if token:
        headers["Authorization"] = "Bearer " + token
    if isinstance(body, (dict, list)):
        body = json.dumps(body).encode()
    r = urllib.request.Request(NORI + path, data=body, method=method, headers=headers)
    with urllib.request.urlopen(r) as res:
        return json.load(res)


def multipart(fields, files):
    b = uuid.uuid4().hex
    out = b""
    for k, v in fields.items():
        out += f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    for k, (name, data) in files.items():
        out += (f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\n'
                f"Content-Type: application/octet-stream\r\n\r\n").encode() + data + b"\r\n"
    return out + f"--{b}--\r\n".encode(), "multipart/form-data; boundary=" + b


token = req("POST", "/api/login", {"username": USER, "password": PASS})["token"]
for app in APPS:
    with open(f"pages/{app}/{app}.xlsx", "rb") as f:
        body, ctype = multipart({"mode": "replace"}, {"file": (f"{app}.xlsx", f.read())})
    imported = req("POST", "/api/import", body, token, ctype)
    names = [t["name"] for t in imported["tables"]]
    tables = []
    for info in req("GET", "/api/tables", token=token):
        if info["name"] not in names:
            continue
        d = req("GET", f"/api/tables/{info['name']}/rows?limit=1000", token=token)
        tables.append({"name": info["name"], "columns": d["columns"], "types": d["types"], "rows": d["rows"]})
    with open(f"pages/{app}/sample.json", "w") as f:
        json.dump({"tables": tables}, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(app, [(t["name"], len(t["rows"])) for t in tables])
