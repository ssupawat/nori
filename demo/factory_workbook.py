"""Build pages/factory/factory.xlsx, the sample workbook of the factory demo app.

Run from the repo root: python3 demo/factory_workbook.py
Three sheets, one per subject, the way a small plant keeps them.
"""
import random
from openpyxl import Workbook

random.seed(7)
OUT = "pages/factory/factory.xlsx"

operators = ["Boonmee", "Wichai", "Suda", "Chai", "Ratana", "Prasert", "Jintana", "Somsak"]
machines = [
    ("M-01", "CNC lathe 1", "Line A"), ("M-02", "CNC lathe 2", "Line A"), ("M-03", "Milling center", "Line A"),
    ("M-04", "Deburring cell", "Line A"),
    ("M-05", "Press 200t", "Line B"), ("M-06", "Press 80t", "Line B"), ("M-07", "Spot welder", "Line B"),
    ("M-08", "Paint booth", "Line B"),
    ("M-09", "Injection molder 1", "Line C"), ("M-10", "Injection molder 2", "Line C"),
    ("M-11", "Packing line", "Line C"), ("M-12", "Label printer", "Line C"),
]
status = ["running"] * 8 + ["idle"] * 2 + ["down"] * 2
random.shuffle(status)

products = {
    "Line A": ["Shaft 12mm", "Gear 24T", "Bushing 30"],
    "Line B": ["Bracket L-40", "Panel clip", "Hinge plate"],
    "Line C": ["Housing cap", "Switch cover", "Cable tie 200"],
}
reasons = ["changeover", "breakdown", "material shortage", "quality check", "planned maintenance"]
notes = {
    "changeover": ["die swap", "new batch setup", "tooling change"],
    "breakdown": ["spindle overheating", "hydraulic leak", "sensor fault", "belt snapped"],
    "material shortage": ["waiting for steel coil", "resin late from supplier", "no cartons"],
    "quality check": ["first article check", "burr found, re-measured", "color mismatch"],
    "planned maintenance": ["weekly PM", "lubrication", "filter change"],
}

wb = Workbook()
ws = wb.active
ws.title = "machines"
ws.append(["code", "name", "line", "status", "operator"])
for i, (code, name, line) in enumerate(machines):
    ws.append([code, name, line, status[i], operators[i % len(operators)]])

ws = wb.create_sheet("work_orders")
ws.append(["wo", "product", "line", "qty_target", "qty_done", "status"])
n = 0
for line, prods in products.items():
    for k in range(6):
        n += 1
        target = random.choice([200, 300, 500, 800, 1000, 1500])
        st = ["done", "done", "running", "running", "planned", "planned"][k]
        done = target if st == "done" else (random.randint(1, 9) * target // 10 if st == "running" else 0)
        ws.append([f"WO-{n:03d}", prods[k % 3], line, target, done, st])

ws = wb.create_sheet("downtime")
ws.append(["machine", "line", "shift", "minutes", "reason", "note"])
for _ in range(28):
    code, _, line = random.choice(machines)
    r = random.choices(reasons, weights=[5, 3, 2, 3, 2])[0]
    mins = {"changeover": (15, 45), "breakdown": (20, 180), "material shortage": (10, 90),
            "quality check": (5, 30), "planned maintenance": (30, 60)}[r]
    ws.append([code, line, random.choice("ABC"), random.randint(*mins), r, random.choice(notes[r])])

wb.save(OUT)
print("wrote", OUT)
