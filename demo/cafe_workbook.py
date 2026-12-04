"""Build pages/cafe/cafe.xlsx, the sample workbook of the coffee shop demo app.

Run from the repo root: python3 demo/cafe_workbook.py
Three sheets, the way a one-counter cafe keeps them.
"""
import random
from openpyxl import Workbook

random.seed(11)
OUT = "pages/cafe/cafe.xlsx"

menu = [
    ("Espresso", "coffee", 55), ("Americano", "coffee", 60), ("Latte", "coffee", 70),
    ("Cappuccino", "coffee", 70), ("Mocha", "coffee", 80), ("Dirty", "coffee", 90),
    ("Thai iced tea", "tea", 60), ("Matcha latte", "tea", 85), ("Lemon tea", "tea", 55),
    ("Cocoa", "other", 65), ("Orange juice", "other", 70),
    ("Croissant", "bakery", 65), ("Banana cake", "bakery", 55), ("Butter toast", "bakery", 45),
]
sold_out = {"Banana cake"}

wb = Workbook()
ws = wb.active
ws.title = "menu"
ws.append(["item", "category", "price", "available"])
for item, cat, price in menu:
    ws.append([item, cat, price, "no" if item in sold_out else "yes"])

ws = wb.create_sheet("orders")
ws.append(["order_no", "customer", "items", "total", "status", "created"])
names = ["Ploy", "Ton", "Mint", "Beam", "Nan", "Arm", "Fah", "Golf", "Joy", "Bank", "Oil", "Pim"]
prices = {m[0]: m[2] for m in menu if m[0] not in sold_out}
n_orders = 26
for i in range(n_orders):
    picks = random.sample(list(prices), random.choice([1, 1, 2, 2, 3]))
    qty = {p: random.choice([1, 1, 1, 2]) for p in picks}
    items = ", ".join(f"{q}x {p}" for p, q in qty.items())
    total = sum(prices[p] * q for p, q in qty.items())
    left = n_orders - i
    status = "new" if left <= 2 else "making" if left <= 4 else "ready" if left <= 5 else "picked up"
    minute = 7 * 60 + 5 + i * 9
    created = f"2026-12-04T{minute // 60:02d}:{minute % 60:02d}:00+07:00"  # Bangkok time
    ws.append([f"{101 + i}", random.choice(names), items, total, status, created])

ws = wb.create_sheet("stock")
ws.append(["ingredient", "qty", "unit", "reorder_level", "supplier"])
for row in [
    ("Coffee beans", 3.5, "kg", 2, "Hill roastery"),
    ("Fresh milk", 6, "L", 10, "Dairy co-op"),
    ("Oat milk", 4, "L", 3, "Wholesale mart"),
    ("Thai tea mix", 0.8, "kg", 1, "Wholesale mart"),
    ("Matcha powder", 0.4, "kg", 0.25, "Tea house"),
    ("Cocoa powder", 1.2, "kg", 0.5, "Wholesale mart"),
    ("Sugar syrup", 2, "L", 1, "made in house"),
    ("Croissants", 9, "pcs", 6, "Bakery next door"),
    ("Cups 16oz", 140, "pcs", 200, "Packaging shop"),
    ("Lids", 320, "pcs", 200, "Packaging shop"),
]:
    ws.append(list(row))

wb.save(OUT)
print("wrote", OUT)
