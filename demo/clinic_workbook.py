"""Build pages/clinic/clinic.xlsx, the sample workbook of the clinic demo app.

Run from the repo root: python3 demo/clinic_workbook.py
Three sheets: the day's visits queue, the week's rota and the staff list.
The same rows as the live demo's clinic tables.
"""
from openpyxl import Workbook

OUT = "pages/clinic/clinic.xlsx"

STAFF = [("Mali", "head nurse", "081-1000"), ("Pranee", "counter", "082-1007"),
         ("Somchai", "counter", "083-1014"), ("Kanya", "doctor", "084-1021"),
         ("Nok", "head nurse", "085-1028"), ("Anan", "counter", "086-1035")]

# queue 101..180: reason, nurse, status (one letter each: w/s/d)
REASONS = {"p": "prescription", "f": "follow-up", "c": "checkup", "l": "lab results", "v": "vaccination"}
NURSES = {"M": "Mali", "K": "Kanya", "S": "Somchai", "N": "Nok", "A": "Anan", "P": "Pranee"}
STATUS = {"w": "waiting", "s": "seen", "d": "done"}
VISITS = """
pMs fKw fSs cNd cKw pAd lSd lPd fNw fAw vSs vKs cPs vMd lAw lMd cPw fKd pNd lKw
lSw lPs cSw pSd pAd vPd lAw cPw fMd lMd pNw vPs vKw lMs vSs fKd pKw lAd vNd lMw
pKs cSs pKs cAd cSd vKs fKw cNs lKs cPw vKd fAd fAw pPd vNw cNd cNw cMs vSd lMw
cPd vAw lKd lKd cSw pAw cKw vPd cSd vNd pKw cSw cMw fKd fMs fSd lNs pNs vSs vSs
""".split()

SCHEDULE = """
Mon morning Anan OPD-1 d|Mon morning Somchai OPD-2 p|Mon morning Pranee OPD-3 d
Mon afternoon Kanya OPD-1 p|Mon afternoon Somchai OPD-2 d|Mon afternoon Pranee OPD-3 d
Tue morning Kanya OPD-1 p|Tue morning Somchai OPD-2 d|Tue morning Somchai OPD-3 d
Tue afternoon Anan OPD-1 p|Tue afternoon Nok OPD-2 p|Tue afternoon Nok OPD-3 d
Wed morning Nok OPD-1 d|Wed morning Somchai OPD-2 d|Wed morning Pranee OPD-3 d
Wed afternoon Mali OPD-1 p|Wed afternoon Pranee OPD-2 p|Wed afternoon Anan OPD-3 p
Thu morning Mali OPD-1 d|Thu morning Mali OPD-2 d|Thu morning Anan OPD-3 d
Thu afternoon Somchai OPD-1 p|Thu afternoon Somchai OPD-2 p|Thu afternoon Mali OPD-3 p
Fri morning Kanya OPD-1 d|Fri morning Nok OPD-2 p|Fri morning Anan OPD-3 d
Fri afternoon Somchai OPD-1 p|Fri afternoon Mali OPD-2 d|Fri afternoon Mali OPD-3 d
""".replace("\n", "|").strip("|").split("|")

wb = Workbook()
ws = wb.active
ws.title = "visits"
ws.append(["queue", "patient", "reason", "nurse", "status"])
for i, code in enumerate(VISITS):
    ws.append([101 + i, f"patient-{i + 1:03d}", REASONS[code[0]], NURSES[code[1]], STATUS[code[2]]])

ws = wb.create_sheet("schedule")
ws.append(["day", "shift", "nurse", "room", "status"])
for line in SCHEDULE:
    day, shift, nurse, room, st = line.split()
    ws.append([day, shift, nurse, room, "published" if st == "p" else "draft"])

ws = wb.create_sheet("staff")
ws.append(["name", "role", "phone"])
for row in STAFF:
    ws.append(list(row))

wb.save(OUT)
print("wrote", OUT, len(VISITS), "visits")
