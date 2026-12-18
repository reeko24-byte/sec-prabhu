# Laporan Tim — the super app

One PWA for four teams: **Security Officer**, **Patrol**, **Walkthrough**, **Security Perkantoran** (SECWAN).
Works on Android (Chrome) and iPhone (Safari), offline, no backend. Each report
goes to WhatsApp as photos + caption in one tap; the Excel is a separate export.

**Status (v56, 2026-11-07)**

| Team | State | Reports |
|---|---|---|
| Security Officer | **built** | Pengecekan (hourly), Laporan Kejadian, Access Control, Body Check, Laporan Shift |
| Walkthrough | **built** | Laporan KP, Laporan LDS, Laporan Kejadian (v41) |
| Patrol | **built** (checkpoint list per patrol, v27) | Mulai Shift (KM awal + photo, v41), Guard tour, Laporan Kejadian, LDS, Akhir Shift |
| Security Perkantoran | **built** (v25) | Visitor counter all day, Laporan Harian at the end of the shift |
| Office | **built** — `D:\Users\reeko\laporan-tools\rekap_harian.py` | Rekap harian per zona (South / North) from the exports |

The old `wt-surveillance` app is to be **retired**; WT crews switch to this app.

Built by copying the proven parts of `wt-surveillance` (photo pipeline, seal,
Exif reader, .xlsx writer, share handling, version marker). The other apps in
`D:\Users\reeko` were read only, never edited.

---

## Publishing (same as WT)

This folder is **not** a git repo. Upload the whole folder to GitHub Pages by
hand. On **every** upload, bump both of these together — they are a pair:

- `CACHE_VERSION` in `sw.js` (now `superapp-laporan-v80`)
- `BUILD` in `js/app.js` (now `v80`)

If files change and `sw.js` does not, phones that already have the app keep the
old files forever. The line at the foot of each main screen prints
`kode v80 · cache v80`; if the two differ, the new version downloaded but the app
has not been restarted. A changed home-screen icon usually only appears after the
app is removed and added to the Home Screen again.

Stored reports survive updates: the phone's database is upgraded in place
(version 2 added the `bySession` index in v10; no report is lost).

---

## How the app is organised

- **One phone, one team at a time.** The first screen picks the team; the phone
  remembers it. "Ganti tim" on a main screen switches.
- **Each team has a session:** Security's is the **shift** (post, crew, BKO,
  shift, date); Walkthrough's is the **day** (team number, crew, route, date).
  All of them live in `state.sessions[team]` and are saved as preferences.
- **`MODULES` in `js/app.js`** is the one table that says, per team: how a report
  is captioned, named, stamped and sealed; its Excel sheets and file name; where
  its session is saved; when a session is still current (a WT day is one
  calendar day; a Security shift only warns when it is over); how to open its
  home and start screens; and how to build a new draft and a saved record.
- Each team has an options file (people, places, wording data) and a records
  file (captions, stamp lines, seal facts, sheets): `options.js` +
  `sec-caption.js` + `sec-records.js` for Security, `wt-options.js` +
  `wt-records.js` for Walkthrough.
- **Photo rules** (suggested / required / maximum per report) are in
  `photoRule()` in `js/app.js`.

**Adding a team** (as Patrol was in v20): an entry in `SA.TEAMS` and in
`MODULES`; an options file (people, places) and a records file (caption,
stamp, seal, sheets); a start screen and a main screen in `index.html`; its
report kinds in `photoRule()` and the form sections. Shared pieces: the LDS
report (`SA.lds`), findings (`SA.findings`), the 5W1H incident form.

---

## Security Officer

### How a shift works

1. **Mulai shift** (once per shift): post, officers on duty (tick order = print
   order; the first name is the reporter), BKO TNI (optional), shift, shift date.
2. The main screen shows the post's badge, the shift, and the **shift
   timeline**: 8 cells — the 7 check hours, then the handover.
3. Five reports:

| Report | When | Photos |
|---|---|---|
| **Pengecekan** | every hour from start+1 to end−1 (7 a shift); "Pukul" is the scheduled hour | 1–2 suggested, not required |
| **Laporan Kejadian** | immediately; one report per incident | 1–4 suggested, not required |
| **Access Control** | whenever goods go in or out, any post; "Pukul" is the actual time | **3 required**: Cargo Manifest, plat nomor, barang |
| **Body Check** | at shift change, any post, either crew; "Pukul" starts at the shift change | 4–6 suggested, not required |
| **Laporan Shift** | by the OUTGOING crew at the end hour; A and B fill themselves | 2–4 suggested, not required |

4. After the shift report, **Mulai shift berikutnya** opens the next shift with
   the handed-over names and BKO already ticked.

Main screen buttons: *Kirim pengecekan* (wide, green), then two pairs of tiles —
*Laporan kejadian* · *Access control*, and *Body check* · *Laporan shift*.

A web app cannot ring the phone every hour while it is closed. The guards set an
hourly alarm in the phone's Clock app; missed hours show on the timeline and in
section A of the shift report.

### 8 reports a shift (v9, Billy 2026-10-01)

The **outgoing** crew sends the shift report at the END of its shift. The
incoming crew's first hourly check is one hour after its shift starts, because
the previous crew's handover already covers that hour. So each shift has
**7 checks + 1 handover = 8 reports**:

| Shift | Checks | Handover |
|---|---|---|
| Pagi 08:00–16:00 | 09:00–15:00 | 16:00 |
| Sore 16:00–00:00 | 17:00–23:00 | 00:00 |
| Malam 00:00–08:00 | 01:00–07:00 | 08:00 |

`SA.checkHours()` in `js/options.js` is the one place this is decided; the
timeline, the hour picker and section A of the shift report all read it.

(The officers had first suggested the incoming crew send the handover; Billy
chose this instead, because section A would otherwise shrink to one hour.)

### The timeline (main screen)

One cell per check hour, then the handover cell (clipboard mark):
green ✓ sent · amber ! missed · blue ring = the hour we are in · dashed = not
yet. Each state has a mark as well as a colour. Tapping an unsent cell opens that
hour's check or the shift report; tapping a **sent** cell opens the report that
was sent (to read or re-send it), and *Laporan shift* asks before a second
handover. Between the shift's start and its first check, the screen says the
handover was already reported by the previous shift.

### Agreed wording (Billy, 2026-10-01)

Recorded here so it is not "tidied" later. Code: `js/sec-caption.js`.

- Header on all five: `To : ARCO` / `Cc : PM, Data Analyst` / `Hal : …`.
- **Post names are the Excel names** everywhere in the text. The badge label
  ("KB KP21", "Stasiun Batang") is only on the photo.
- **Full names from the list, no ID numbers.**
- **BKO is the last numbered line** of every officer list, `-` when none; the
  number is counted (2 officers → `3. BKO TNI`).
- **Pengecekan:** *Pukul 02:00 WIB, Petugas Security Pos \<POS\> [bersama BKO
  TNI] mohon izin untuk melaporkan situasi \<POS\> saat ini. Petugas standby di
  pos penjagaan setelah melaksanakan patroli dan Guard Tour Point. Situasi dan
  kondisi \<POS\> saat ini terpantau dalam keadaan aman dan terkendali.* —
  "bersama BKO TNI" only when a BKO is on duty. Closing: *Demikian Komandan,
  laporan dari Petugas Pos \<POS\>.* then *Salam hormat,* and the names.
- **Laporan Kejadian (5W1H since v13):** Apa, Siapa, Kapan, Dimana, Mengapa,
  Bagaimana, then Tindakan and a Pelapor list. Kapan is pre-filled with
  *Pukul HH:MM WIB* (the time the report is opened, editable); Bagaimana is a
  larger box for the chronology; every box has a hint. Multi-line answers
  (Bagaimana, Tindakan) keep their further lines under the value. Until v12 it
  was the seven SIADIDEMENBABI questions: *Dengan apa* is gone, and *Bilamana*
  became Kapan (same stored key, so older incidents still export their time).
  Incidents saved before v13 still export their *Dengan apa* answer, in a
  "Dengan apa (lama)" column that appears only when such an incident is in the
  export.
- **Laporan Shift:**
  - **Section A lists every check hour of the shift**, each with ✓ and **who
    sent it** (since v17), or `— tidak ada laporan` when nobody did (Billy
    confirmed he wants the missed hours listed, not hidden). Example, Sore:
    ```
    A. PEMERIKSAAN DAN CEK LIST :
       - Pukul 17:00 WIB ✓ (IRFAN MAHENDRA)
       - Pukul 18:00 WIB ✓ (ALAM ILAHI)
       - Pukul 19:00 WIB — tidak ada laporan
       …
    ```
    Shift reports saved before v17 print the bare ✓.
  - Section B heading uses *apa, siapa, kapan, dimana, mengapa, bagaimana*
    (5W1H, like the incident report); each type reads `None`, or `Ada, lihat
    Laporan Kejadian pukul 02:51 WIB (IRFAN MAHENDRA)` for this phone's
    reports, or `Ada, lihat Laporan Kejadian dari ALAM ILAHI` for one marked as
    the partner's (both, joined by `;`).
  - Section C: Jam serah terima (the shift's end; required), Shift lanjut (the
    incoming names + BKO), Situasi akhir. KM Akhir was removed on request.

### Access Control (v8, from the officers' review 2026-10-01)

Goods only; every post. Title `LAPORAN ACCESS CONTROL <POS>`. Fields: Barang
keluar / masuk; **Pukul** = the actual time (time picker, typed or scrolled);
**Dari** defaults to the post; **Menuju** and **ACC oleh** are typed. Sentence:
*Pukul 20:15 WIB, petugas melakukan access control barang keluar dari SPO menuju
Segmen 9. Barang tertera di Cargo Manifest dan telah di-ACC oleh Pak Haris.*
then *Situasi aman, nihil temuan.* ("nihil taruna" in the sample was read as
autocorrect). Three photo slots, **all required**, each stamped with its subject
("Foto: Plat Nomor Kendaraan") and filed in that order. The camera unlocks once
Menuju is filled, because the route is printed on the photo. The date follows
Pukul (see "Dates of typed times" below): 23:50 saved at 00:10 is dated the day
the goods left. Names follow the app's list (YOSAFAT, not the sample's "YOSAFAT
KRESNO").

### Body Check (v15, Billy 2026-10-01)

Metal-detector body check of the staff coming in and going out at shift change.
Every post; not on the timeline (a separate button, like Access Control); sent by
whichever crew does it — filed under the shift open on the phone, so an incoming
crew checking before the handover report appears under the outgoing crew's names
(accepted by Billy). Title `LAPORAN BODY CHECK <POS>`. Sentence:
*Pukul 08:00 WIB, saat pergantian shift, petugas melakukan body check
menggunakan metal detector terhadap karyawan yang masuk dan keluar KOTA BATAK
JUNCTION.* then *Situasi aman, nihil temuan.* — or, with **Ada temuan**,
*Temuan: \<typed\>.* (the finding is then required). One sentence, no head
count (Billy).

**Pukul defaults to the nearer shift change** of the current shift: Malam opened
at 07:20 starts at 08:00 (outgoing crew), at 00:20 at 00:00 (incoming crew);
the guard can change it (a note under the field says so). Dated by the rule
below, so the 08:00 default typed at 07:40 is today and Sore's 00:00 typed at
23:50 is tomorrow. Photos 4–6 suggested, never gated. Photo band: *LAPORAN BODY
CHECK · Pukul 08:00 WIB* and *Metal detector · Nihil temuan / Ada temuan*. Excel
sheet **Body Check** (Pukul, Hasil, Temuan, …). Stored as `bodyTime`,
`bodyResult`, `bodyFinding` — deliberately not LDS's `result`/`finding`.

### Dates of typed times (v16)

Access Control's Pukul, Body Check's Pukul and LDS's Jam are dated by one rule
(`typedTimeDate` in `js/app.js`): the day that puts the time between **20 hours
before now and 4 hours after**. Goods out 23:50 saved 00:10 → yesterday; 08:00
typed at 07:40 → today; 00:00 typed at 23:50 → tomorrow; 23:00 reported at 11:30
the next morning → yesterday. It is anchored to now, not to the shift, so a
shift nobody closed on the phone cannot drag the date back. (Until v15 Access
Control and LDS used "later than now + 5 minutes = yesterday", which dated a
time written a little in advance as yesterday.)

### Two guards, two phones (v17, Billy 2026-10-01)

Each guard runs the app on their **own phone**, and the two often take turns
with the hourly check. A phone cannot see what the other sent (no backend), so
without help the handover would print the partner's hours as `— tidak ada
laporan` and the partner's incidents as `None`. So a guard **marks what the
partner sent** (Billy: both places, show who sent it, incidents too):

- **On the timeline:** tapping an unsent hour opens its check form, which now
  has *"sudah dikirim rekan dari HP-nya? Tandai saja — tanpa foto"* with a
  button per partner (*Dikirim ALAM ILAHI*). The cell turns ticked but
  **outlined, not filled**; tapping it again offers *Batalkan tanda*.
- **In the shift report:** every row of A that this phone did not send, and
  every incident type in B, can be tapped: *dikirim rekan?* → the partner's
  name → (next partner…) → none. Rows this phone sent are fixed.
- **The partner** is anyone on the shift but the first ticked name (the phone's
  owner and reporter). On a one-person shift nothing changes.
- A check this phone sent always wins over a mark. The marks are kept on the
  shift session (`session.partner`), so they survive closing the app and a
  mid-shift correction (*Ubah*), and are gone when the next shift starts.
- It is an honour system; the real reports are in the WhatsApp group, so a
  wrong mark is easy to catch.
- Both guards may export Excel from their own phones, so the office gets **two
  files per post per shift**. The Shift sheet separates *Pengecekan Terkirim*
  (this phone), *Dikirim Rekan* (marked, with the name) and *Pengecekan Kosong*.

### Personnel (from `Database Personil.xlsx`, corrected on purpose)

`js/options.js`. The Excel is wrong in these places; do not "fix" back to it:
KOTA BATAK KP 21–28 are one post **KOTA BATAK KP 21**; Yessicika Relaise Tamba and Mega Suryaningrumnugroho left out for now. **MANGGALA BOOSTER** is spelled as in the Excel and the badge (it
was MENGGALA until v18; a phone with a shift saved under the old name carries on
under the new one).

## Patrol (v20–v21, Billy 2026-10-01)

Source: `Database Personil.xlsx`, sheet **PATROL** — 8 zones of 8 people, each
with its segments. Data: `js/patrol-options.js`; texts, stamps, seals, sheets:
`js/patrol-records.js`.

**The crews are PATROL 1–8, not zones** (Billy, v21). South: Patrol N = ZONA N.
North does not follow the numbers (Billy, corrected 2026-10-05):

| Patrol | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Sheet's zone | ZONA 1 | ZONA 2 | ZONA 3 | ZONA 4 | ZONA 8 | ZONA 5 | ZONA 6 | ZONA 7 |
| Segments | SEG 1, 2, 3 | SEG 3, 4 | SEG 5, 3 | SEG 3 | SEG 6, 11B, 11A | SEG 8, 9, 7 | SEG 7 | SEG 10/12 |
| Area | South | South | South | South | North | North | North | North |

The crew and segments come with the zone; the vehicle and the badge stay with
the patrol number. (v21–v27 had Patrol 6 = ZONA 7 and Patrol 8 = ZONA 5; the
checkpoint lists showed the swap, fixed in v28.) A shift saved before the fix
takes the patrol's current segments when the app starts (v29).

The start screen shows which sheet zone a patrol is ("ZONA 8 di Database
Personil").

1. **Mulai shift**: Patrol (1–8; that patrol's people listed first), personil (tick
   order = print order, the first is the reporter), Personil TNI (optional),
   **kendaraan**, **KM awal**, shift (the same Pagi / Sore / Malam as
   Security) and date.
2. **Laporan guard tour** — one per guard-tour (RFID) checkpoint, the agreed
   monitoring report:
   ```
   LAPORAN MONITORING PATROLI SECURITY PT PRABHU

   HARI    : KAMIS
   TANGGAL : 01 OKTOBER 2026
   JAM     : 00:00 WIB s/d 08:00 WIB
   PATROL  : PATROL 4 · SEG 3
   AREA    : BALAI RAJA PINGGIR

   A. TOTAL PERSONIL : 3 (TIGA)
      1. METRO MANALU
      2. NAULIANTO
      3. TNI : PRADA BUDI
   B. KENDARAAN : TOYOTA HILUX BM 8035 QI
   C. GUARD TOUR : Pengecekan Vent Cocks dan Warning Sign KP 47+900
   D. CUACA DAN KONDISI JALAN : Cuaca / Jalan / Kemacetan / Tabrakan
   E. GANGGUAN : six types, each Nihil or "Ada, lihat Laporan Kejadian pukul …"
   F. TEMUAN / KEJADIAN : Nihil, or Temuan / Tindak lanjut / Status
   G. FIELD INTERVIEW : the four fixed lines, editable
   Demikian laporan Patroli Security PT Prabhu.
   ```
   - The check **replaces "Nihil"** in C. TNI is the last numbered line and is
     counted in the total (`3. TNI : -` when none, not counted).
   - **Titik** (v27, Billy 2026-10-05): picked from the **patrol's checkpoint
     list** (`SA.PATROL.checkpoints` in `js/patrol-options.js` — facilities and
     titik rawan, 5 to 23 per patrol). Each row shows whether it was checked
     this shift (✓ time) or *belum*; a titik rawan carries a tag. A listed
     point asks **Kondisi fasilitas: Aktif / Tidak Aktif** — nothing picked
     beforehand, so the crew taps one at every point (required to save, v29);
     picking another point clears it. In C as "Kondisi fasilitas : …"; AREA
     gets "(titik rawan)", frozen on the record (`rawan`, v29). The last row,
     *Lainnya — ketik sendiri*, types a point that is not on the list; typed
     points are offered again next time (`patrolAreas` on the phone). Typing a
     name that **is** on the list switches to that point (so its condition is
     asked).
   - G: what the crew last sent is offered on the next report.
   - Photos 1–4 suggested, never required.
3. **Laporan kejadian (Gangguan)** — one per disturbance, sent at once, 5W1H
   like Security's: Illegal Tapping, Pencurian, Penyetopan, Demo, Perkelahian,
   Dll (typed). The next guard tour's E points to it.
4. **Laporan LDS** — the shared LDS report, "Patrol 4"; any segment, the
   patrol's first by default.
5. **Laporan akhir shift** — KM awal / KM akhir (typed; a lower KM akhir is
   refused) and the **jarak tempuh**; this shift's checkpoints and findings
   (frozen when saved); **E. FASILITAS** — "N dari M titik dicek", then the
   points found *Tidak aktif* and the points **not checked this shift** by
   name (v27). Unchecked points are a **notice, never a block** (Billy): the
   form says "k dari M titik belum dicek — tertulis di laporan. Laporan tetap
   bisa dikirim." Reports saved before v27 re-send with their old Fasilitas
   1–3 lines. Speedometer photos (start and end)
   suggested, 2–4. **G. SERAH TERIMA** (v24, Billy): the handover time (the
   shift's end) and the **incoming crew** — picked from the patrol's people
   (others behind *Tampilkan patrol lain*), **required**, with *TNI shift
   lanjut* as the last numbered line. After sending, *Mulai shift berikutnya*
   opens the next shift with that crew, the patrol, vehicle and KM carried over.
   Excel: *Shift Lanjut* and *TNI Lanjut* columns on Akhir Shift. An end-of-shift
   report saved before v24 (no incoming crew) is re-sent without section G.

**Vehicles** (Billy's new list, 2026-11-23, v58) — picked by default for the patrol, another
one or *Ketik sendiri* when swapped; the report prints the plate:

| Patrol | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Plate (v62) | BM 8166 QT | BM 8167 QT | BM 8168 QT | BM 8169 QT | BM 8170 QT | BM 8206 QT | BM 8207 QT | BM 8171 QT |
| Before (v22–v57) | BM 8036 QI | BM 8034 QI | BM 8035 QI | BM 8033 QI | BM 8031 QI | BM 8032 QI | BM 8541 SJ | BM 8248 QD |

The former cars stay in `formerVehicles` (patrol-options.js): the office tool needs them for the GPS
of older shifts, and a phone whose last shift used one starts the next on the patrol's new car.

**Checkpoints** (v27): Billy's list per patrol, typos tidied (Launcer,
Recivee, Vantchock, Menggala Boster, Sesudsh) and tags written one way
(`04-SBV-001 A`, `KP 3+400`). A guard tour counts for a point by the point
picked, or by a typed name that matches it. The **main screen** lists the
points not yet checked this shift under the guard-tour button ("Belum dicek
shift ini (k)"), quiet at first and amber in the shift's last two hours (the
screen refreshes every minute and when the phone wakes, v29); the button says
"N dari M titik dicek". On the end-of-shift form the checklist comes first;
below it only what it does not show — typed points and findings. Excel: Guard Tour gains *Titik Rawan* and
*Kondisi Fasilitas*; Akhir Shift has *Titik Daftar*, *Titik Dicek*, *Belum
Dicek* (numbers) and *Daftar Belum Dicek*, *Fasilitas Tidak Aktif* (names) in
place of the placeholder Fasilitas 1–3 columns (still exported for reports
saved before v27).
Only this phone's guard tours count (one crew, one car).
**Badge:** Billy's "TEAM Patrol N" artwork (`assets/badges/patrol-N.png`) top
right of every photo, and the band reads **SECURITY PATROL - PATROL N**. Photo
code: `PAT-VERIFY`.

## Security Perkantoran — SECWAN (v25, Billy 2026-10-02)

Office security at two of Security's posts, **one officer each**: SORA —
Yessicika Relaise Tamba; AREA MELUR — Mega Suryaningrumnugroho (the two left out
of the Security roster). Always **Pagi, 08:00–16:00**. One report per officer
per day, sent **at the end of the shift**. Data: `SA.OFFICE` in
`js/options.js`; texts, stamp, seal, sheet: `js/office-records.js`.

1. **Mulai hari:** the post (SORA / AREA MELUR) and the officer (the post's
   own first; the other office's for a day one covers for the other). A new
   day opens the start screen again, as for Walkthrough.
2. **Tamu hari ini:** a counter on the main screen — **+1 Tamu** at each visit
   (its time is kept), **−** to undo the last one (asks first). Every tap is
   stored at once, so the count survives closing the app.
3. **Laporan akhir shift** — the report:
   ```
   To  : ARCO
   Cc  : PM, Data Analyst
   Hal : LAPORAN SECURITY PERKANTORAN SORA

   Hari/Tgl : KAMIS, 1 OKTOBER 2026
   Shift    : PAGI, 08:00 WIB s/d 16:00 WIB

   NAMA PETUGAS :
   1. YESSICIKA RELAISE TAMBA

   Laporan standby, situasi area sementara aman terkendali, temuan nihil.

   Jumlah tamu pukul 08:00–16:00 WIB : 6 orang.

   Terima kasih.
   ```
   Jumlah tamu comes from the counter and can be corrected on the form — a
   correction is kept as a difference ("koreksi +1"), so visitors tapped
   after it still count;
   the situation sentence is editable ("taruna" in Billy's sample was
   "temuan"). Photos **4–6 suggested** (guest book, the area, other), never
   required.
4. **Kept until Simpan:** the form's photos and text are saved on the phone as
   they change and come back when the form is opened again — after *Batal*,
   closing the app, or a restart. Photos are written only when they change,
   text a moment after typing stops. **Reset foto dan isian** clears them (asks
   first; the count goes back to the counter's). Sending clears the kept draft.
   The main screen says "N foto tersimpan, belum dikirim" (also after an earlier
   report of the day was sent).
   - **Not sent by the next day?** When a new day starts, the app asks:
     *"Laporan JUMAT, 2 OKTOBER 2026 belum dikirim (N foto). Kirim sekarang?"* —
     it opens that day's report (its date, its counter, its photos); or, if
     not, offers to throw it away. Never lost silently.
   - The counter refuses a tap once the day is over (a screen left open past
     midnight) and opens the start screen.
   - This is a general mechanism (`keep` in a team's `MODULES` entry, e.g.
     `keep: { office: ['situation', 'visitorsAdjust'] }`); any other report
     written over a whole shift can switch it on the same way.
5. Badge: the **post's own** (SORA / Area Melur). The photo stamp has no visitor
   count (it changes all day, which would mark earlier photos out of date).
   Photo code `OFF-VERIFY`. Excel: `SECWAN_<POS>_….xlsx`, one sheet *Laporan
   Harian* (Jumlah Tamu as a number, Jam Tamu, Situasi), slate `#4A5A6A`. No
   incident report (Billy).

---

## Walkthrough (v11–v12, Billy 2026-10-01)

Source: `Database Personil.xlsx`, sheet **WT** — 34 people in 8 groups (13
teams), each group with its zone and routes. Data: `js/wt-options.js`.

1. **Mulai hari**: pick the **team number (1–13)**; the group's people are
   listed first (anyone can be picked — crews lend people; switching to another
   group clears names from the old one); pick **today's route** from the group's
   routes (decided daily; "Tampilkan semua rute" for a crew sent elsewhere). The
   team's badge `wt-N.png` goes on every photo.
2. **A WT day is one calendar day.** When the saved day is not today — the next
   morning, or the app left open past midnight — the app opens the start screen
   again, pre-filled with the last team, crew and route and a "Hari baru" note,
   so today's reports are never filed under yesterday's crew.
3. **Laporan KP** — the approved WT report, unchanged from the old WT app:
   `LAPORAN TEAM WT`, ✅ per name, Location / Segment / KP / Size Pipe / Note.
   The segment list puts today's route first. KP is typed as `XX+XXX` (printed
   `XX + XXX`); KP numbers for part-segment routes (Booster KBJ, SBV, Tie In
   Benar) are deferred. **3 photos required.** After sending, *Laporan KP
   berikutnya* starts the next KP.
4. **Laporan LDS** — answering a leak-detection ticket from SPO:
   ```
   Izin lapor Pak @SPO ORA, Tim WT 1

   LAPORAN TIM WT 1
   1️⃣ …
   Hari/Tgl : …   Jam : 23:40 WIB   Loc : SOUTH AREA
   Segment  : 1 KP 02 + 130 (GS 1 Minas)

   Melaporkan:
   - Team menanggapi adanya laporan notifikasi LDS di Segment 1 KP 02 + 130.
   - Team melakukan penyisiran radius 500 m dari titik deteksi …
   - Team tidak menemukan adanya crude atau kebocoran pada pipa PTG.
   - Area ROW PTG saat ini terpantau aman …

   Cc :

   Terima kasih
   ```
   - **Jam** is the actual time (see "Dates of typed times" under Security).
   - **Radius** is pre-filled 500, digits only, and **required** — the report
     never invents a radius.
   - **Ditemukan indikasi** replaces the last two lines with the typed finding
     (required).
   - **At least 4 photos required** (5–6 suggested). Ticket number: on hold.
   - **@-tags:** WhatsApp only makes a real tag (one that notifies) when it is
     picked from its own list, and each phone shows the tagged name as saved in
     ITS contacts. So the report prints "@SPO ORA" as plain text and leaves Cc
     empty; the send screen tells the guard to add the real tags in WhatsApp.
   - LDS is written once (`SA.lds` in `js/wt-records.js`) for Patrol to reuse.

**Names** follow the WT sheet in full (e.g. DEWANGGA SALSABILLA, IBNU AL
MUJAHIDIN); some differ from the old WT app's list on purpose.

**Heads-up for the master Excel tool** (`wt_tracker.py` in `D:\Users\reeko\wt-tools`):
it reads the OLD WT app's spreadsheets. The new files put the headers on row 8
and have different columns, so that tool needs updating before it can merge
them.

---

## Findings and the daily summary (v18, Billy 2026-10-01)

Pertagas's *Laporan Harian Shift Pengamanan Jalur* (from the Palembang zone,
`Downloads\Laporan Harian Shift Pengamanan Jalur Rev_0.xlsx`) is a
**reference** for a daily summary per zone, made on the office laptop from the
phones' Excel exports by **`rekap_harian.py`** in `D:\Users\reeko\laporan-tools`
(built 2026-10-02; its own README explains it, and a simulated day of all three
teams is in `laporan-tools\contoh\2026-10-02`). What the phones collect for it:

- **Zones.** South Area: SORA, AREA MELUR, KOTA BATAK JUNCTION, KOTA BATAK KP
  21, DSP. North Area: SPO, WAREHOUSE BUMBUNG (was WAREHOUSE, v41), ST BATANG, MANGGALA BOOSTER, DUMAI
  METERING. WT groups already had theirs. The summary's header names the zone's
  two **ARCO** (Area Coordinators, office hours) instead of Pertagas's Komandan
  Regu and CMS: North — Dadang Kurnia, Deni Maulana; South — Dino Julivan, Yudi
  Hardianto.
- **Findings** (`js/findings.js`): a Security incident, a Body Check with *Ada
  temuan*, a WT KP with *Lainnya*, an LDS with *Ditemukan indikasi*. Each has a
  **Tindak lanjut** (required — an incident's is its Tindakan) and a **Status**,
  *Open* (default) or *Close*, both printed in the WhatsApp text (`Status :
  Open`). An LDS with nothing found counts as closed in the Excel.
- **Tutup temuan.** Since v41 it lives in **Laporan kejadian** (every team that
  has findings, WT included): tapping it lists the cases still Open — an
  incident, a body check find, a KP *Lainnya*, an LDS find, a guard-tour find —
  each with **Tutup temuan**, above a **Kejadian baru** button; cases closed in
  the last 7 days are folded below. Riwayat still shows the *TEMUAN OPEN* badge
  but no longer the button. Tutup temuan It opens a short report (Pukul, Tindak lanjut, photos 1–2
  suggested) that sends **UPDATE TEMUAN \<POS / TIM WT N\>** — Temuan,
  Keterangan, Dilaporkan, Ditutup, Tindak lanjut, `Status : Close` — and marks
  the original closed (`closedAt`). The update is filed **where the finding
  was** (its post, patrol or WT team), even if the phone has moved since. A
  finding sent from the partner's phone is not in this phone's Riwayat; it is
  closed from that phone. If the WT day (or a shift) has to be started first,
  the app says so and opens the close form right after *Mulai*. The close report
  carries the finding's first photo code, so the office tool can match it
  either way.
- **WT asset tags** (Pertagas B.II), all optional on each Laporan KP: *Patok
  ROW*, *Warning Sign*, *Cathodic*, *Center Line* — each Baik / Rusak / Hilang
  (tap again to clear) — and a count of buildings on the ROW: *Rumah, Sekolah,
  Pabrik, Kebun, Kantor Pemerintah*. The text gets `Aset : …` and `Bangunan ROW
  : …` lines only when something was tagged, so an ordinary KP report keeps the
  approved five lines. The tool adds them up per day.

## v41 changes (Billy, 2026-10-20)

- **Laporan Kejadian on WT.** The same form as Patrol: Illegal Tapping,
  Pencurian, Penyetopan, Demo, Perkelahian, Dll, then 5W1H and Tindakan. Text
  `LAPORAN KEJADIAN TEAM WT n`; the WT Excel gets a **Kejadian** sheet (before
  Update Temuan). WT's *Update Temuan* sheet is filled by Tutup temuan closing a
  KP *Lainnya*, an LDS find or (now) a kejadian.
- **Patrol starts with KM awal.** After *Mulai shift* the app opens **Mulai
  Shift — KM Awal**: the speedometer reading (digits) and one speedometer photo,
  both required. Until it is saved every other Patrol report redirects there.
  It is not sent on its own: Laporan Akhir Shift opens with that photo already in
  it and KM awal filled and locked; KM akhir is required. A shift started before
  v41 counts as started. The setup screen's KM field is hidden. A wrong KM
  awal (v42): Akhir Shift shows **KM awal salah? Ulangi foto KM awal** — a new
  Mulai Shift (new KM, new photo) that returns to Akhir Shift; only until an
  Akhir Shift is saved. Mulai Shift goes into no sheet: it is left out of the
  export counts but marked exported with the rest, so clearing removes it.
- **Justifikasi.** In Laporan Akhir Shift each point not checked has a
  *Justifikasi* box, **required** — save says "Isi dulu: justifikasi N titik yang
  belum dicek". The text prints `1. <point> — Justifikasi: <reason>`; the Excel
  has a *Justifikasi Belum Dicek* column (`point: reason; …`).
- **Export waits for the handover report.** Security (Laporan Shift) and Patrol
  (Laporan Akhir Shift): while the shift running on **this phone** has reports
  but no handover report, *Buat file Excel* is disabled with a button to fill it.
  An earlier shift without one is only named (it can no longer get one). A shift
  with only its Mulai Shift record has nothing to export, so it does not block.
  **Export shift sebelumnya saja** (v47, Billy 2026-10-22): while the running
  shift blocks, this button exports only the earlier shifts' reports (a crew
  that forgot to export) -- the running shift's stay unexported for its own
  export after its handover report. *Sertakan juga laporan shift ini* goes back.
- **Names.** WAREHOUSE → **WAREHOUSE BUMBUNG** (a shift saved under the old name
  carries on under the new one; old exports are renamed when read). The badge
  still reads "Warehouse" until Billy sends new artwork. Patrol 5: *CGS 001 -
  CGS 002 Jl. Simpang Bangko* removed, the two SBVs merged into *SBV 001/002
  Segment 6 KP 11+850 Simpang Bangko* (10 points).

## Shared by every team

### The photo

- **Badge top right**, every badge at the same height (10% of the frame's
  shorter side): the post's badge for Security, `wt-N.png` for Walkthrough. Files
  in `assets/badges/`; replace one to change it. **Since v14 the white card is
  see-through** (45%, `CARD_OPACITY` in `js/photo.js`) so the scene behind the
  badge can still be made out; the logo and words stay solid. Each pixel's
  opacity goes from 45% (pure white) to solid (ink), so letter edges blend
  cleanly. Removing the card entirely was tried and rejected: the dark-blue post
  name vanishes on a dark photo. Comparison: `design/badge-opacity-compare.png`.
- Bottom band: report type, place, crew, report-specific lines (the route and
  photo subject for Access Control, the result for Body Check, KP and condition
  for a WT KP, KP and result for LDS), time, coordinates, address.
- Bottom right: the verification code — `SEC-VERIFY` (Security) or `WT-VERIFY`
  (Walkthrough). It detects a photo edited after the app wrote it; it is not a
  signature. The same code is in the Excel's *Kode Foto* column.
- Gallery pictures are stamped with their own Exif time/place, never the phone's.

### The Excel

One file per export, per team:

| Team | File name | Sheets | Colour |
|---|---|---|---|
| Security | `SECURITY_<POS>_<date>_<time>.xlsx` | Pengecekan, Kejadian, Access Control, Body Check, Shift | navy `#0A5C8C` |
| Walkthrough | `WT_TIM<N>_<date>_<time>.xlsx` | Laporan KP, LDS | dark green `#548235` |
| Patrol | `PATROL_<N>_<date>_<time>.xlsx` | Guard Tour, Kejadian, LDS, Akhir Shift, Update Temuan | blue `#0090C8` (the dashboard's own) |

Every sheet is laid out like Prabhu's own *Daily Report Dashboard Patroli*
workbook: Prabhu logo, a title band and column headers in the **team colour**, a
Prabhu green (`#6FB92C`) subtitle band, an info row (Periode / Pos or Tim /
Jumlah / Diexport) on light green, a `No` column, zebra rows, Arial 10, no
gridlines, landscape page, and a note on how to read the photo codes. Colours:
`SA.EXCEL_THEMES` in `js/options.js`.

**The column headers are on row 8**, so a script reading these files must skip
seven rows (pandas: `header=7`).

Photos at 5.00 × 3.75 cm; Waktu / Kode / Lat / Long per photo. Access Control has
three named photo columns (Cargo Manifest, Plat Nomor Kendaraan, Barang); other
sheets get as many photo columns as their busiest row needs (at least 3 for WT
KP, 4 for LDS). The Kejadian sheet gains a "Dengan apa (lama)" column only when
an incident saved before v13 is exported. The Shift sheet has *Pengecekan
Terkirim* / *Dikirim Rekan* / *Pengecekan Kosong* (v17). Since v18 every
Security sheet has a **Zona** column; findings have **Tindak Lanjut** and
**Status**; WT's Laporan KP has the asset and building columns; and both
workbooks have an **Update Temuan** sheet. Android saves the file (Chrome will
not share .xlsx); send it from WhatsApp › Lampirkan › Dokumen.

**Hapus data yang sudah diexport** removes only reports that were exported AND
sent to WhatsApp, and never the current shift's or day's. A finding that is
still **Open** is kept for **30 days** so it can still be closed from Riwayat;
after that it is cleared like the rest (by then it has usually been closed from
the partner's phone, and its photos must not pile up).

### Look and feel

- **Prabhu green is the main colour** (Billy's choice): the logo's leaf green
  `#4AC231` fills main buttons and selections, with DARK text on it — white on
  that green is only 2.3:1. Header is deep Prabhu green `#1D5217`. Sky
  `#01ACF1` is only the focus ring and the timeline's "now" ring. Navy stays in
  the badges and the Excel. Tokens are at the top of `styles.css`.
- **App icon** is Billy's flat vector set: shield, pin and road on Prabhu green.
  Chosen over his boot/guard-post picture because it stays readable at
  home-screen size. `icons/` holds the rounded `any` icons, full-bleed
  `maskable` ones for Android, `icon-180.png` for iPhone, and `icon.svg`;
  `design/icon-master.svg` is the source; the old picture is
  `design/icon-old-boot.webp`.
- **Type is Barlow / Barlow Condensed** (SIL OFL — `assets/fonts/OFL.txt`),
  latin subset, bundled so it works offline (≈135 KB). Condensed for the header,
  labels, button titles and hour numbers. The photo stamp uses the system font.
- **Dark theme follows the phone's setting** — for night shifts. Checked for
  contrast in both.
- Report form: Save is pinned to the bottom and says *Menyimpan…* while it
  works (and waits while a photo is still processing); the caption preview is
  folded (the send screen shows it in full).
- Name picker shows the print order inside the tick circle (1, 2, 3); it says
  "pos" on Security's screens and "tim" on Walkthrough's.

Design references used: the `frontend-design`, `ui-ux-pro-max` (installed as a
user skill on this PC) and `web-design-guidelines` skills.

---

## Files

| Path | What it is |
|---|---|
| `D:\Users\reeko\laporan-tools\rekap_harian.py` | **outside this folder** — the office's daily summary per zone, from the exports (own README; never upload it with the app) |
| `index.html` | every screen, plus the SVG icon set |
| `styles.css` | colour tokens, light/dark themes, all components |
| `js/app.js` | screens and the report engine; **`MODULES`** (per-team behaviour), `photoRule()` |
| `js/options.js` | teams, Security posts / roster / shifts, **`checkHours()`**, Excel themes, badge list, date helpers |
| `js/sec-caption.js` | Security: the five WhatsApp captions (the agreed wording) |
| `js/sec-records.js` | Security: photo stamp lines, seal facts, the five Excel sheets |
| `js/wt-options.js` | Walkthrough: groups, people, routes, segments, KP helpers |
| `js/wt-records.js` | Walkthrough: KP caption, **LDS caption (shared)**, stamps, seals, sheets |
| `js/sheets.js` | the Excel sheet builder shared by every team |
| `js/findings.js` | findings shared by every team: Tindak lanjut, Status, the UPDATE TEMUAN text |
| `js/patrol-options.js` | Patrol: Patrol 1–8 (mapped from the sheet's zones), people, vehicles, checkpoints per patrol (titik rawan marked), gangguan, field interview |
| `js/office-records.js` | Security Perkantoran: the daily report, stamp, seal, sheet |
| `js/patrol-records.js` | Patrol: guard tour, akhir shift and kejadian texts, stamps, seals, sheets |
| `js/xlsx.js` | the .xlsx writer — dashboard layout, logo, team colour |
| `js/photo.js` · `seal.js` · `exif.js` · `geo.js` | photo pipeline (from WT); the see-through badge card is in `photo.js` |
| `js/db.js` | IndexedDB: reports + preferences (version 2, `bySession` index) |
| `sw.js` | offline cache — **bump `CACHE_VERSION` every upload**; badges cached best-effort |
| `assets/badges/` | Security post badges, WT team badges, Patrol 1–8 badges |
| `assets/brand/prabhu-logo.png` | the logo on every Excel sheet |
| `assets/fonts/` | Barlow + licence |
| `icons/`, `favicon.ico` | app icons |
| `design/` | icon sources; `badge-opacity-compare.png` (the v14 badge choice) |

---

## Testing

**Verified** by driving the app in a browser at phone size, light and dark:

- Security: setup; hourly check with a photo (badge and stamp at full size);
  incident without photos, and in 5W1H (v13); access control (required fields
  and photos block saving; slot stamps; caption); body check (v15–v16: Pukul
  defaults to the nearer shift change and is dated today, typed time, Ada temuan
  needs the finding, photo hint at 0 and 2 photos); shift report (A and B filled
  from the other reports); the 8-cell timeline and handover cell; next-shift
  prefill.
- Patrol (v20–v21): start of shift (patrol, people, typed vehicle, KM awal); guard
  tour (area and check required, area remembered); a Pencurian incident and
  the next guard tour's E pointing to it; LDS (the patrol's segment); akhir shift
  (KM lower than the start refused, 82 km worked out, facilities, summary);
  *Mulai shift berikutnya* (patrol, vehicle, KM carried, next shift and date);
  Riwayat with Tutup temuan; v21: Patrol 5 lists ZONA 8's people, its badge on
  the main screen and on a stamped photo with "SECURITY PATROL - PATROL 5".
  All three teams' v20 workbooks opened in real Excel 16.
- The office tool (2026-10-02) on a simulated day of every team: 98 exports
  made with this app's own code, 422 reports; both zone summaries opened in
  real Excel 16 (see `laporan-tools\README.md`).
- Two guards, two phones (v17): marking an hour from the timeline's check form
  (cell outlined, count and "Belum dikirim" updated), undoing it there; marking
  and unmarking an hour and an incident type in the shift report; the caption's
  A and B with names; the Shift sheet's three columns (Node).
- The see-through badge (v14) on a generated day and night scene — no real
  field photo was at hand; judge it on the first real photos.
- Walkthrough: start screen (team, names, routes); new-day rule (next morning
  and past midnight); KP report (mask, 3 required photos, caption, stamp with
  `wt-9` badge); LDS (radius and finding required, 4 photos, caption, tag
  reminder); each team's history shows only its own reports.
- Every generated workbook type was opened in **real Excel 16 on this PC** (no
  repair prompt) and rendered to check the layout — re-checked for v16 with all
  five Security sheets, the Body Check sheet, a multi-line Bagaimana and the
  "Dengan apa (lama)" column.
- In Node: every caption, stamp line and seal; the typed-time date rule against
  seven cases (before/after midnight, ahead of now, reported the next day).
- The service worker's install was checked in a Node simulation with one badge
  failing on purpose (the install still completes).

**Not verified — needs a real phone:** camera, GPS prompt, Add to Home Screen,
the home-screen icon, offline start, the database upgrade on a phone with saved
reports, and the WhatsApp share. The test browser blocks the service worker and
has no share sheet.

**Testing locally:** serve the folder (`python -m http.server 8765`) and open it
in a browser. After editing a file, the browser may keep serving the old copy
from its HTTP cache — reload with the cache bypassed before trusting a result.

---

## Code reviews

### First review (v10)

1. **Clearing exported data** removes only reports exported AND sent, never the
   current shift's.
2. A photo still being stamped when the guard leaves a report is **dropped**,
   not added to the next report; **Save waits** while a photo is processing.
3. The report **preview** showed "undefined, NaN" as the date — fixed.
4. The **version marker** compares versions as numbers (as text, v10 < v9).
5. A **sent timeline cell** opens the sent report; no accidental second handover.
6. **Access Control's date follows its Pukul.**
7. **Jam serah terima is required.**
8. The once-a-minute refresh reads only the current shift (`bySession` index).
9. Access Control slots redraw once per keystroke and reuse thumbnails.
10. Excel row numbers come from the row position.

### Second review (v12)

1. **A WT day is one calendar day** (see Walkthrough, point 2).
2. **LDS radius**: digits only, required; never an invented 500 m.
3. Changing the WT **team number to another group** drops the old group's names.
4. A photo picker returning when **no report is open** is ignored.
5. The name picker says **"tim"** on the WT screen.
6. **Badges are cached best-effort**: one slow badge no longer fails the whole
   offline install.
7. **One sessions map** and a fuller `MODULES` table — Patrol is one entry, not
   new branches.
8. The chip rows share `renderChoice`.
9. Both main screens use one counter (`renderCount`).

### Third review (v16)

Eight findings on v13–v15; seven fixed, one accepted:

1. The photo hint said "Belum ada foto" with 1–3 photos attached; it now says
   "2 foto, disarankan 4–6 — tetap bisa dikirim."
2. *Accepted:* a Body Check is filed under the shift open on the phone.
3. One date rule for every typed time (see "Dates of typed times").
4. One closing line, `CLEAR_SITUATION`, for Access Control and Body Check.
5. "Dengan apa" from before v13 is still exported.
6. Multi-line answers stay under their value in the caption.
7. Body Check has its own field names (`bodyResult`, `bodyFinding`).
8. A stale "all three" comment.

### Fourth review (v23)

Ten findings on v17–v22, all fixed:

1. Open findings are kept 30 days, then cleared (a finding closed from the
   partner's phone used to stay on this phone, with its photos, for ever).
2. UPDATE TEMUAN is filed where the finding was, not where the phone is now.
3. *Mulai shift berikutnya* from a shift report saved as MENGGALA starts the
   next shift at MANGGALA BOOSTER (`SA.canonicalPost`).
4. Patrol's typed incident type is labelled *Jelaskan (Dll)*, Security's
   *Jelaskan (Other)*.
5. *Ketik sendiri* (Patrol vehicle) starts empty, never with an earlier plate.
6. Tutup temuan before the WT day / shift is started: a message, then the
   close form opens after *Mulai*.
7. One `SA.sentence` instead of three copies.
8. The Update Temuan and LDS sheet columns are shared (`SA.findings
   .closeColumns`, `SA.lds.columns`) instead of written per team.
9. The Patrol start screen calls its pick a patrol (`patrolId`, `p-unit`), not
   a zone (`zone` means North/South Area everywhere).
10. One table of form sections per report kind (`FORMS` in `js/app.js`).

### Fifth review (v26)

Nine findings on v24–v25 (and the office tool), all fixed: an unsent office
report is offered on the next day instead of being lost; a corrected visitor
count no longer freezes later taps; the tool counts a re-sent office report
once (the latest); photos are no longer rewritten on every keystroke; no
counting after midnight; the main screen mentions kept photos even after a
send; pre-v24 Patrol reports re-send without an empty G; the keep-until-Simpan
mechanism is general (`keep`); the office report uses Security's To/Cc/Hal
header (`SA.secCaption.header`).

### Sixth review (v29)

Ten findings on v27–v28, all fixed: a saved Patrol 6/8 shift takes the
corrected segments at start-up (`refresh` in the module); the Patrol main
screen follows the clock like Security's; the titik rawan flag is frozen on
the guard tour; Kondisi fasilitas starts unpicked and is required; a typed
name on the list becomes that point; pre-v27 end-of-shift reports keep their
Fasilitas columns in the Excel; the rawan tag stays visible on the amber
notice; the end-of-shift form no longer lists the tours twice. In the office
tool, a shift without an end-of-shift report has its checklist worked out from
its guard tours; the unused `areas` field is gone.

### Field bugs, 2026-10-18 (v36 diagnostics)

1. *Hourly checks show "!" at the end of the shift and the Excel finds no
   reports*: nothing in the app deletes them; the phone was looking at another
   copy of the app's storage (iPhone: Safari vs the home-screen icon; Android:
   Chrome vs Samsung Internet). The version line on every main screen now says
   which copy is open and how many reports it holds -- a screenshot from the
   two moments settles it. Waiting for the guards' answers.
2. *"Tidak dapat mengirim pesan kosong" sending a check*: WhatsApp's own
   message; the app cannot see it. Suspected: the top-row contact shortcut of
   Android's share menu. **Kirim foto saja** + **Kirim teks saja** get the
   report out either way.

### Field bugs, 2026-11-02 (v55 data log)

1. *DSP, PAGI 2 Nov — hourly checks reached WhatsApp, but the guard's export had
   none and every hour was marked "dikirim rekan"*: the app saves before it
   opens WhatsApp, so the reports existed on that phone; one Chrome tab (v54),
   no Hapus, no Ubah, no earlier export (the guard, via Billy). The likeliest
   cause: the phone wiped the site's storage (Chrome under storage pressure, or
   a cleaner app; `navigator.storage.persist()` is asked, but a plain tab rarely
   gets it). Proof for the next time: v55's *data HP sejak* on the version line
   and in every export jumps when storage is wiped. The office rebuilt the four
   hours the photos show (`laporan-tools\alat\manual_export_dsp.js`). The same
   guard's hours were put on him by his partner on 30 Okt with no check in his
   export — the office tool now flags that pattern (*Periksa data*).
2. *Patrol MALAM filed under the evening's date* (11 end reports in October):
   tapping MALAM before midnight kept the evening's date. v55: from 20:00, MALAM
   takes tomorrow's date and says so.

---

## Open items

**Patrol** — the checkpoint lists are in (v27), Patrol 6 / 8 zones corrected
(v28). Each patrol's wilayah kerja as a KP range (on hold). Two guards on two phones is not handled for Patrol (one crew,
one car).

**Walkthrough**

- KP numbers of Booster KBJ, SBV1/2A/2B and Tie In Benar (to fill route ranges).
- LDS ticket number (on hold).
- Retire `wt-surveillance` once the crews have switched; update `wt_tracker.py`
  for the new Excel layout.

**Upload v68** — index.html, styles.css, sw.js and the whole js folder (v67 and v68 together; js/backup.js is new); check *kode v68 · cache v68*. The office tool's exe of 15 Dec reads v68 and every older export.
**Upload v66** — the v65 list below (v66 changes index.html, sw.js, js/app.js, js/options.js, js/patrol-options.js, js/wt-options.js); check *kode v66 · cache v66*. Upload BEFORE the date in `SA.RULES_FROM`: the phones switch by themselves.
**Upload v65** — index.html, styles.css, sw.js, js/app.js, js/options.js, js/patrol-options.js, js/patrol-records.js, js/sec-records.js, js/sec-caption.js, js/wt-options.js, js/wt-records.js (plus the v64 list); check *kode v65 · cache v65*. Then rebuild the office tool's exe (done 12 Dec).
**Upload v64** — the v63 list (v64 changes js/patrol-options.js, js/app.js, sw.js); check *kode v64 · cache v64*.
**Upload v63** — the v62 list plus js/db.js and js/xlsx.js; check *kode v63 · cache v63*.
**Upload v62** — the v61 list (v62 changes js/patrol-options.js, js/app.js, sw.js); check *kode v62 · cache v62*.
**Upload v61** — the v60 list (v61 changes js/app.js and sw.js only); check *kode v61 · cache v61*.
**Upload v60** — index.html, styles.css, sw.js, js/app.js, js/options.js, js/mgmt-records.js, js/findings.js, js/patrol-options.js (v57 + v58 + v60 together; v59 is the board add-on in superapp-laporan2, not here); check *kode v60 · cache v60*.
**Upload v58** — the v57 files plus js/patrol-options.js (see v58 below); check *kode v58 · cache v58*.
**Upload v57** — Manajemen (see v57 below). Earlier: **Upload v56** (js/app.js, js/patrol-options.js, js/patrol-records.js, js/options.js, index.html,
sw.js) **before 12 Nov** — the two checks a shift start that day — and check phones show
*kode v56 · cache v56*. Tell the Patrol crews: each point twice, going out and coming back, a new
photo each time. Ask guards whose phones lose data whether a
cleaner app clears Chrome.

**Office:** `Rekapitulasi Laporan` (in `D:\Users\reeko\laporan-tools`) makes the
Rekap Harian and each team's daily and monthly reports, and checks the data
(*Periksa data*). It reads the v55 data log only as text so far.

**Everyone:** a real-phone test (see Testing), including two phones on one
shift.

---

## Version history

| | Change |
|---|---|
| v1 | Security Officer: hourly check, incident, shift report; Excel; send to WhatsApp |
| v2 | Redesign: Prabhu colours from the badges, dark mode, shift timeline |
| v3 | Prabhu green as main colour; first own icon |
| v4 | *Menyimpan…* state on save (ui-ux-pro-max review) |
| v5 | Barlow fonts; boot/guard-post icon |
| v6 | Flat vector icon set with maskable Android icons |
| v7 | Excel in the Daily Report Dashboard style, one colour per team |
| v8 | Access Control report |
| v9 | 8 reports a shift: checks start+1…end−1, handover by the outgoing crew |
| v10 | Fixes from the first code review |
| v11 | Walkthrough: KP report and LDS report; report engine made team-aware |
| v12 | Fixes from the second code review |
| v13 | Laporan Kejadian in 5W1H (Apa, Siapa, Kapan, Dimana, Mengapa, Bagaimana) |
| v14 | Photo badge: white card see-through (45%), logo and words solid |
| v15 | Body Check report (metal detector, at shift change) |
| v16 | Fixes from the third code review |
| v17 | Two guards, two phones: mark the partner's checks and incidents; section A shows who sent each hour |
| v18 | Zones; findings with Tindak lanjut and Status, closed later by Tutup temuan; WT asset tags and building counts |
| v19 | MANGGALA BOOSTER (was spelled MENGGALA): post name, staff list and Billy's corrected badge |
| v20 | Patrol: guard tour per checkpoint, gangguan incidents, LDS, akhir shift with km and facilities (placeholders) |
| v21 | Patrol numbered PATROL 1–8 (North inverted from the sheet's zones); Patrol N badges; "SECURITY PATROL - PATROL N" on the photo |
| v22 | Patrol vehicles: the real plates, one per patrol, picked by default |
| v23 | Fixes from the fourth code review |
| v24 | Patrol akhir shift: G. Serah terima with the incoming crew (required) |
| v25 | Security Perkantoran (SECWAN): visitor counter, end-of-shift report kept on the phone until Simpan |
| v26 | Fixes from the fifth code review: kept drafts made general, offered on the next day, cheap to save; corrections survive later taps |
| v27 | Patrol checkpoint list per patrol: guard tour picks a point (Aktif / Tidak Aktif), main screen and akhir shift name the points not checked — a notice, not a block |
| v64 | Guard tour point Control Box KP 4+900 Segment 3 moves from Patrol 3 to Patrol 1 for shifts from 1 Dec 2026 |
| v65 | Rekonsiliasi 10 Dec: camera only; patrol and WT in order with a skip (reason + photo); a missed hourly check saved with reason + photo; mirror on access control; "-" is no reason |
| v66 | One start date for every v65 rule: `SA.RULES_FROM` in js/options.js (16 Dec 2026); reports dated before it keep the gallery and the old forms |
| v68 | Access Control is three menus (Screening Personil, Barang, Kendaraan + mirror), each report Masuk or Keluar; Giat / MWT / Visit at the post and as a Jenis for the ARCO; Sosialisasi for Patrol |
| v67 | Reports that went missing: a second copy of every report, the open form kept |
| v63 | Saving survives a database connection Chrome closed ("The database connection is closing"); Excel photos shrunk to 1024 px (about half the file) |
| v62 | North patrol cars swapped (Billy, 27 Nov): Patrol 6 BM 8206 QT, Patrol 7 BM 8207 QT, Patrol 8 BM 8171 QT |
| v61 | Patrol: a shift more than an hour past its end takes only Akhir Shift and Tutup temuan; any other report opens Mulai shift with the shift of now |
| v60 | Manajemen: **Laporan kejadian** (the incident form, Open/Close, Tutup temuan; the PM picks North/South), Pukul as one time / range / s/d selesai, Giat E per post with roster names, Giat F per hour, editable closing line |
| v58 | Patrol cars: the new plates BM 8166–8171 QT, BM 8206 QT, BM 8207 QT; the old list kept as `formerVehicles` |
| v57 | **Manajemen**: ARCO North, ARCO South and the PM -- Laporan giat (A–J) and Laporan kegiatan (5W1H, Who by party, How as a timeline), kept until Simpan, stamped photos, Excel *Laporan Giat* / *Laporan Kegiatan* |
| v56 | Patrol checks each point twice a shift from 12 Nov 2026, going out (Berangkat) and coming back (Kembali), each its own guard tour and photo: pass worked out and shown, on the caption, stamp and Excel (*Putaran*); a point checked once needs its justifikasi at Akhir Shift; new Akhir Shift columns *Titik Dicek 2x*, *Sekali Saja*. MANGGALA BOOSTER: BAYU JULIANSAH |
| v55 | Data that goes missing from a phone (2026-11-02): *data HP sejak* and *N dihapus* on the version line and in every export; Hapus warns twice for a report not yet in an Excel; a red warning, and a question, before hours are marked as the partner's when this phone sent none; a banner with *Buka di Chrome* inside WhatsApp or any WebView; MALAM chosen from 20:00 takes tomorrow's date (Patrol and Security) |
| v54 | Every caption's colons line up in WhatsApp: `SA.aligner` pads labels to the same WIDTH in Roboto (WhatsApp's Android font; measured character widths + letter-pair kerning in `options.js`), not the same number of letters. Measured: all 32 label groups within 3.1 px (were up to 28.6 px, about 7 spaces). WT KP uses the same aligner (wide gap kept). Patrol Mulai Shift: blank line between sections B and C |
| v53 | WT caption: no blank line before the Bangunan ROW separator either |
| v52 | WT caption: each list straight under its heading (no blank line after *Asset:* or *Bangunan ROW*) |
| v51 | WT caption uses short asset names (Billy): Boundary, WS Kecil, WS Besar, Cathodic, Sign Obvitnas, KP Sign, Aerial Marker -- the form, photo stamp and Excel keep the full names |
| v50 | WT Laporan KP caption in Billy's new format: LAPORAN TEAM WT n, 👷‍♂️ crew, Zone / Segmen / Size pipa / Kp (colons lined up by measured spaces for Roboto), Note sentence "Izin lapor pak, Team WT n melakukan penyisiran di segment s KP k." + Aman sentence or the finding with Tindak Lanjut and Status Temuan, numbered Asset and Bangunan ROW lists (counted only; left out when none). Aman gets an optional **Catatan tambahan** for routine work the group should see (not a finding); Excel column *Catatan Tambahan* |
| v49 | WT form hints (form only, names unchanged): Obvitnas Sign (Merah), KP Sign (Rambu No KP) |
| v48 | WT assets = ARROW's asset types without the fixed facilities (SBV, Launcher, Receiver, Tie-In, Pump Booster): Boundary KP (was Patok ROW), Warning Sign Kecil (was Warning Sign), Warning Sign Besar, Cathodic, Obvitnas Sign, KP Sign, Aerial Marker (KP Sign Payung). Renamed types keep their keys, so reports already on phones count under the new names |
| v47 | Export: **Export shift sebelumnya saja** while the running shift has no handover report yet -- a missed export of the previous crew can go out at once, without waiting for this shift's end |
| v46 | Walkthrough export file name carries the crew's first names too, without a shift: `WT_TIM9_AriDennyMuhammad_<date>_<time>.xlsx` (Billy) |
| v45 | WT condition photos per item, not per asset type (Billy): two broken warning signs and a missing patok = 3 + 3 photos; the hint names them ("Patok ROW 1, Warning Sign 2") |
| v44 | Patrol 5: *CGS 001 - CGS 002 Jl. V HO* removed (9 points). WT: *Center Line* renamed **Aerial Marker** (the form says "(KP Sign Payung)"; same key, so reports already on phones carry over). Each asset counted Rusak or Hilang on a KP needs a photo of its condition: 3 + 1 per such asset, required; every photo's stamp gets "Aset rusak/hilang: Warning Sign 1 Rusak" |
| v43 | Export file name says whose shift it is: `SECURITY_KBKP21_MALAM_DadangAhmad_<date>_<time>.xlsx` — underscores only between the parts (Billy): the post's short file name (`SA.FILE_POSTS`: MELUR, WHBUMBUNG, STBATANG, METERING, MANGGALABOOSTER, DSP, KBKP21, KBJ; SORA and SPO as they are), the shift(s), the officers' FIRST names run together (two shifts: `SORE-MALAM`; more than 4 names end in `Dll`). Same for SECWAN; Patrol stays `PATROL_3_…`. Patrol 5: guard tours under the old SBV 001 / SBV 002 names count for the merged point (`pointAliases`; the office tool reads it too) Walkthrough unchanged (no shift) |
| v42 | Fixes from the v41 code review: a wrong KM awal can be redone from Akhir Shift; Tutup temuan tapped before the start opens after it; Ubah to another shift no longer carries the old KM awal; the closed-cases list works on iPhone; Mulai Shift left out of export counts; an incident without a team is Security's |
| v41 | Tutup temuan moved into Laporan kejadian (Open cases + Kejadian baru); WT Laporan Kejadian; Patrol Mulai Shift with KM awal + speedometer photo (rides with Akhir Shift, KM awal locked, KM akhir required); Justifikasi required per unchecked point; Export waits for Laporan Shift / Akhir Shift of the shift on this phone; WAREHOUSE BUMBUNG; Patrol 5 SBV merge |
| v40 | Walkthrough roster updated (Billy, 2026-10-20): every placeholder replaced with a name |
| v39 | Every Excel export says which app made it ("Diexport : … · app v39"; the office tool warns when a file is newer than it knows). WT asset form shorter: Baik always, "+ Rusak / Hilang" opens the other two; focus stays on the counter tapped |
| v38 | Walkthrough: assets **counted per condition** (Baik / Rusak / Hilang counters per asset; a KP can hold 2 warning signs, 1 broken); caption "Warning Sign 2 Baik, 1 Rusak"; Excel one number per cell ("Warning Sign Baik" …); reports before v38 read as one each |
| v37 | Fixes from the seventh review: one share routine (send and Excel export share the "menu still open" guard), the report count follows every add/delete, version line readable (12 px, ink-2) |
| v36 | Diagnostics for two field bugs (2026-10-18): the version line says how the app was opened (ikon layar utama / tab browser), the browser and how many reports the phone holds; iPhone in Safari warns that its reports are separate from the icon's; the send screen offers **Kirim foto saja** / **Kirim teks saja** when WhatsApp says "Tidak dapat mengirim pesan kosong" |
| v30 | Patrol 5: the four Jl. Arjuna KPs are one checkpoint ("KP 6+500, 6+000, 18+000, 5+000 Jl. Arjuna Segment 6, 11B"), 12 points |
| v29 | Fixes from the sixth code review: saved Patrol sessions take corrected segments, condition must be tapped, rawan frozen, main screen refreshes, old Excel columns kept |
| v28 | Patrol 6 = ZONA 5 (SEG 8, 9, 7, Sigit Surya's crew), Patrol 8 = ZONA 7 (SEG 10/12, Fengki Hutasoit's crew) — were swapped |

## v57 (2026-11-17) — Manajemen: ARCO North, ARCO South and the PM

Billy (2026-11-17): a section for Management, the Area Coordinators and the Project Manager, with the
reports they already send in WhatsApp (samples in `Downloads\FITUR TAMBAHAN\Contoh Laporan ARCO dan PM.txt`).
Team id `mgmt`, label **Manajemen**, `js/mgmt-records.js`. Billy chose: the PM uses the same two forms; the
Who list is grouped by party; stamped photos (never required) and an Excel export.

- **Start of day**: unit ARCO NORTH (DENI MAULANA, DADANG KURNIA), ARCO SOUTH (YUDI HARDIANTO, DINO JULIVAN,
  the tool's spelling) or PM (ARI SEPTIA T). Picking a unit ticks all its people: the two ARCOs of an area
  report together. One day per session, like Walkthrough.
- **Laporan giat** (kind `giat`): items A–J as the ARCOs write them -- Nama Arco / Nama PM, Hari/Tgl (+ Pukul,
  optional), Supervisi, Lokasi (one per line), Nama Personil, Kegiatan Supervisi, Temuan, Event dll,
  Kejadian AGHT, Kendala (empty = Nihil). Supervisi, Lokasi and Kegiatan are required.
- **Laporan kegiatan** (kind `event`): one event in 5W1H -- WHEN (Hari/Tgl, pukul mulai, selesai or
  "s/d selesai"), WHERE, WHAT, WHO **one card per party** (PTG, PHR, PDC, Security, BKO TNI, Pamovitnas,
  Rifansi, OSCT offered, anything typed) with its names one per line, WHY, HOW as a timeline (each step an
  optional time; a new step starts at the last one's), and a closing line. Pukul mulai, Where and What
  required.
- Header `To : Junior Officer Security`, `Cc : PM, Data Analyst` (the PM's own: `Cc : Data Analyst`),
  `Hal : LAPORAN GIAT ARCO NORTH` / `LAPORAN KEGIATAN …`. The sender adds the WhatsApp @-tags (shared text
  cannot make them). Signed `Salam,` + the unit.
- Both are **kept on the phone until Simpan** (the v26 `keep` mechanism): typed over a few sittings,
  Batal keeps them, Reset clears them, the next day offers to send or discard an unsent one.
- Photo stamp `MANAJEMEN · ARCO NORTH`, the supervisi or the event, `Oleh: names`; the Prabhu logo in the
  corner (no unit badge yet); seal `MGT1`, `MGT-VERIFY`.
- Excel `MANAJEMEN_ARCONORTH_DeniDadang_<date>_<time>.xlsx`, plum (6B3F69): sheets **Laporan Giat** and
  **Laporan Kegiatan** (only those with rows), headers on row 8 like every team; Kegiatan has *Who* as
  "party: names" lines and *Jumlah Hadir*.
- The office tool's Refresh puts these files in `MANAJEMEN\<month>`; no rekap reads them yet.

**Upload v57** (index.html, styles.css, sw.js, js/app.js, js/options.js, js/mgmt-records.js) and check
*kode v57 · cache v57*.

## v56 (2026-11-07) — each checkpoint twice, going out and coming back

From the meeting of 6 Nov (Billy): Patrol checks every point on its list **twice a shift**, once going
out and once coming back, each with its own guard tour report and its own photo. For shifts dated
**from 12 November 2026** (`SA.PATROL.TWO_PASS_FROM` in `patrol-options.js`, Billy 2026-11-07); a shift
before that date works as v55 (one check is enough), whichever version the phone runs.

- **Which pass**: worked out, never asked. The first guard tour at a listed point this shift is
  *Berangkat*, the second *Kembali*, any later one *Tambahan* (`SA.patrolRecords.passFor`). The form
  says it before saving ("Laporan ini: pengecekan ke-2 · Kembali"); the record keeps `pass` and `passNo`.
  A typed point (Lainnya) has no pass.
- **On the report**: caption C. GUARD TOUR gets "- Putaran : Kembali (pengecekan ke-2)"; the photo's
  first stamp line "GUARD TOUR KEMBALI · …"; the Excel Guard Tour sheet a column **Putaran**. The seal
  facts are unchanged (old seals still check).
- **The checklist**: a point is done with two checks (`SA.patrolRecords.done` / `once`). Main screen
  "x dari y titik dicek 2×" and "Belum dicek 2× (berangkat dan kembali)", a point checked once
  "— kembali belum (berangkat 08:20)"; the point list "✓ 08:20 · kembali belum".
- **Akhir shift**: every point not done needs its justifikasi, as before (a notice, never a block on the
  guard tours; the end report waits for the reasons): "kenapa tidak dicek saat kembali" for a point
  checked once. Caption E: "a dari n titik dicek 2× (berangkat dan kembali)", *Belum dicek* and
  *Dicek sekali, belum kembali* (with the time and the reason); D lists each tour with its pass.
- **Excel Akhir Shift**: the old columns keep their meaning (*Titik Dicek* = checked at least once, so
  an older Rekapitulasi reads them as before); new *Titik Dicek 2x*, *Sekali Saja*, *Daftar Sekali Saja*,
  *Justifikasi Sekali Saja* (blank before 12 Nov). `points[]` frozen in the end report now carry `times`
  and `need`.
- The office tool (`laporan-tools`) counts the same way from 12 Nov (`rekap_harian.TWO_PASS_FROM`).

Also: MANGGALA BOOSTER roster *BAYU JULIANSYAH* → **BAYU JULIANSAH** (Billy, 2026-11-07).

Verified: in Node with the app's own code (passes, checklist, captions, stamp, sheets; a shift of
11 Nov has no pass), the office tool's simulator (`simulasi.js`, 11 and 12 Nov), and in the browser at
phone size (with the start date moved back on the test page only): Berangkat then Kembali at one point,
the hint, main screen, point list and Akhir Shift with both kinds of justifikasi. Not on a real phone.

Changed: js/patrol-options.js, js/patrol-records.js, js/app.js, js/options.js, index.html, sw.js
(BUILD = CACHE_VERSION = v56).

## v55 (2026-11-02) — data that goes missing from a phone

Field case: DSP, PAGI 2 Nov, a guard's hourly checks reached WhatsApp but were gone from
his phone by the end of the shift (he pressed neither Hapus nor Ubah; one Chrome tab), and
the hours were then marked as his partner's. The app saves before it sends, so the reports
existed; the likeliest cause is the phone wiping the site's storage (Chrome under storage
pressure, or a cleaner app). v55 makes this visible and harder to cover up:

- **Data log**: the version line and every export now say *data HP sejak …* when this copy's
  storage started empty (a first install, or a wipe -- the time jumps after one) and
  *N dihapus (7 hari)*; each deletion is logged with the button that did it (prefs
  `dataSince`, `deleteLog`).
- **Hapus** on a report not yet in an Excel warns twice ("BELUM ada di Excel … hilang").
- **No check of one's own in the shift**: a red warning at the shift report's section A
  and on the check form, and a question before an hour is marked as the partner's
  (once per shift report).
- **Opened inside another app** (WhatsApp's own browser, any WebView): a red banner with
  *Buka di Chrome*.
- **MALAM from 20:00** on both start screens takes tomorrow's date, and says so; another
  shift puts today's back; a date typed by hand stays. (11 Patrol end reports in October
  were filed under the evening's date.)

Changed: js/app.js, js/sheets.js, index.html, styles.css, sw.js (BUILD = CACHE_VERSION = v55).

## v58 (2026-11-23) — new patrol cars

Billy's list: Patrol 1–6 = BM 8166 QT … BM 8171 QT, Patrol 7 = BM 8206 QT, Patrol 8 = BM 8207 QT.
The old plates moved to `SA.PATROL.formerVehicles` (same order). `SA.currentPlate(plate)` turns an old
plate into that patrol's new one; the Patrol start screen uses it when it carries the last shift's car
forward. A shift already running keeps the car it started with.

Changed: js/patrol-options.js, js/app.js, sw.js (BUILD = CACHE_VERSION = v58).

## v60 (2026-11-23) — Manajemen: incidents, and the forms the ARCOs actually write

From four of the ARCOs' own WhatsApp reports (Billy, 23 Nov):

- **Laporan kejadian** on the Manajemen screen: the same chooser as every team (Masih Open + Tutup temuan,
  Kejadian baru) and the same incident form (pipeline types, 5W1H, Tindakan, Open/Close). The PM picks the
  area (North/South, required); an ARCO's is its own. Caption under the Manajemen To/Cc header; Excel sheets
  *Kejadian* and *Update Temuan* with Patrol's columns plus Unit/Zona -- the office tool reads them (a file
  holding only incidents is recognised by its Unit column). Not kept: sent at once, like every team's.
- **Pukul**: *Jam saja* (15:21 WIB), *Sampai jam* (09:30–16:00 WIB, end required), *s/d selesai*. Records
  without a mode print as before.
- **Giat E** per post / patrol / WT team, picked from the area's list (the PM: all), names tapped from that
  roster, others typed; caption "- POS" then numbered names; Excel *Personil* "Pos: names" + *Jumlah Personil*.
- **Giat F** as entries with a time each ("- Pukul : 10.00 WIB", text indented, "- " lines kept as points,
  a blank line between). A kept v57-v59 draft's plain text moves into one entry / one typed group.
- **Kalimat penutup** (Kegiatan, Kejadian): "Demikian Komandan laporan kegiatan/kejadian ini." by default.

Changed: index.html, styles.css, sw.js, js/app.js, js/mgmt-records.js, js/findings.js (refOf keeps `unit`)
(BUILD = CACHE_VERSION = v60). Tested in the browser (PM incident -> Tutup temuan, giat form) and with the
office tool's tests; not on a phone.

## v61 (2026-11-24) — a finished Patrol shift can't take new reports

PATROL 1's phone kept SORE 22 Nov and filed the whole of 23 Nov's SORE (18 reports, 17:34-23:41) under it; the
office saw 23 Nov SORE as missing. The main screen only warned ("Shift ini sudah selesai").

Now, once a Patrol shift is more than an hour past its end (`sessionOver`):
- Akhir Shift and Tutup temuan still open (the end report is often written late), and *Ulangi foto KM awal*
  from inside Akhir Shift;
- Mulai shift, guard tour, Laporan kejadian, LDS open the start screen with the shift of now (a toast says
  which shift is over); a Tutup temuan asked for then opens after the new shift's KM awal;
- a shift that was never started takes nothing.

Security is unchanged (its sessions never expire, v16). The office tool's *tanggal-shift* check (24 Nov) finds the
cases already sent. Changed: js/app.js, sw.js (BUILD = CACHE_VERSION = v61).

Code review fixes (same day, still v61):
- A started Patrol shift that is over and has **no Akhir Shift yet** opens Akhir Shift first ("Kirim Laporan Akhir
  Shift dulu"), never the start screen -- a new shift would replace it on the phone and its Akhir Shift could not be
  sent afterwards. With its Akhir Shift sent, other reports go to the start screen as above.
- A Giat / Kegiatan draft kept before v60 keeps its Pukul meaning (start, no end = s/d selesai).
- Giat E: a post picked with no names is asked for before saving ("Isi dulu: nama personil ST BATANG"); names kept
  from before v60 (no post) print without a "- -" heading.

## v62 (2026-11-27) — North patrol plates

Billy: Patrol 6 = BM 8206 QT, Patrol 7 = BM 8207 QT, Patrol 8 = BM 8171 QT (were 8171 / 8206 / 8207). South and
Patrol 5 unchanged. A finished shift's car is carried to the next by plate, so a phone whose last shift used the old
default keeps that plate until the crew picks the right one on the start screen. Changed: js/patrol-options.js,
js/app.js, sw.js (BUILD = CACHE_VERSION = v62).

## v63 (2026-11-28) — "Gagal menyimpan ... database connection is closing"; smaller Excel files

WT TIM 6 could not save a KP report (so it never reached WhatsApp either): *Gagal menyimpan: InvalidStateError:
Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.* db.js opened the phone's
database once and kept that connection forever; when Chrome closes it (the phone short of storage, the site's data
cleared, another copy opening a newer version) every later save failed until the app was reopened. Now the
connection's close is noticed (onclose, onversionchange), a transaction on a closed one opens a new connection and
tries once more, and a failed or blocked open is not kept. If Chrome closed it because it CLEARED the data, the new
database is empty -- the version line's *data HP sejak* shows that; the report on screen is saved all the same.

The same export was 26 MB: 24 KP x 3 photos of 1600 px (about 350 KB each). The Excel now holds each photo at most
1024 px wide (JPEG 0.7, about 160 KB; measured on that file: 26 MB -> about 12 MB). The stamp and verification code
stay legible; the photo on the phone and in WhatsApp is unchanged. Manual exports built in Node keep full photos.
Changed: js/db.js, js/xlsx.js, js/app.js, sw.js (BUILD = CACHE_VERSION = v63).

Code review fixes (same day, still v63):
- The car carried into the next Patrol shift is swapped for the patrol's car now only when it was that patrol's default
  on the last shift's date (`SA.PATROL.vehicleHistory`, `SA.patrolVehicleOn`); a car a crew picks stays. The next fleet
  change is one more entry in vehicleHistory (formerVehicles stays: the office tool reads it for old GPS).
- A write aborted because the connection closed mid-write (no error of its own) runs once more on a new connection;
  the abort handler alone decides (onerror used to reject first, with an empty error). Real errors still fail.
- An open rejected as "blocked" closes its connection if it succeeds later.
- Export yields to the screen between photos (scheduler.yield, else setTimeout) and says "Mengecilkan dan menulis foto".
- /simplify: xlsx.js shrinks with photo.js's own resize and JPEG steps (SA.photo.scaled / jpeg) and frees each canvas at once.

## v64 (2026-11-30) — Control Box KP 4+900 Segment 3 to Patrol 1, from 1 December

Billy: the point moves from Patrol 3's list to the end of Patrol 1's (after 03-PL-001 (Segment 3A) NBS) for shifts
dated 1 Dec 2026 on -- the SORE crews of 30 Nov keep the old lists even on v64. `SA.PATROL.checkpointMoves`
{point, from, to, since}; `SA.patrolPoints(id, shiftDate)` applies them (the shift's date, else today). From 1 Dec
Patrol 1 checks 9 points (twice a shift), Patrol 3 checks 6. The office tool reads the same moves. Changed: js/patrol-options.js, js/app.js, sw.js (BUILD = CACHE_VERSION = v64).

## v68 (2026-12-15) — access control in three menus, Giat / MWT / Visit, Sosialisasi

Asked by the client through Billy. The new menus appear as soon as the phone has v68: no start date.

- **Security ▸ Access Control** opens three menus:
  - *Screening Personil* (kind `body`): Masuk / Keluar, Tamu / Mitra / User, how many people, names, company, purpose,
    who they meet; with **metal detector or manual (tanpa metal detector)**; a find opens as before.
  - *Barang* (kind `access`): goods in or out, each item with its amount, manifest number, the carrier (vehicle or by
    hand), ACC. Three photos: manifest, plate or carrier, goods.
  - *Kendaraan* (kind `vehicle`): in or out, plate, type, driver, passengers, purpose, and the **mirror** under the
    vehicle: Aman / Ada temuan / Tidak dilakukan with a reason. Photos: plate, mirror. The mirror left the goods form.
- **In and out are never matched** (Billy, 15 Dec: "remove the genap requirement"): two guards use their own phones, so
  no phone knows who is still inside. A report says only which way it went.
- **Giat / MWT / Visit** (kind `event`) at the post; the ARCO's Laporan kegiatan has the same Jenis. The office tool never
  adds the two together: the same MWT is often reported by both.
- **Patrol ▸ Sosialisasi** (kind `social`): where, who, how many, the topics, the response. The topics and audiences in
  js/patrol-options.js (`SOCIAL_TOPICS`, `SOCIAL_AUDIENCE`) are a first draft: there is no official list yet.
- Excel: new columns at the end of *Access Control* and inside *Body Check*; new sheets *Access Kendaraan*,
  *Giat MWT Visit*, *Sosialisasi*; *Laporan Kegiatan* + Jenis. Sheet names of older versions are unchanged.
- sw.js fetches with `cache: 'reload'`, so an update never installs a file the browser still had from before.
- Stress test: 24 of 24 scenarios (23 and 24 are new).

## v67 (2026-12-15) — reports that went missing

Found with the stress test in `D:/Users/reeko/superapp-test` (real Chrome, killed at random moments); everything below
except `durability` was reproduced first. **Run it before every upload.**

- **The main cause: Chrome deletes the database.** Killed in the middle of a write, IndexedDB can be left torn; at the next
  start Chrome logs "Corruption: checksum mismatch ... recovering from a corrupted (and deleted) database" and every
  report is gone. (3 times in about 650 kills of a v67 without the copy.) **js/backup.js** keeps a second copy of every
  report in Cache Storage (`laporan-cadangan`), written before the database, with the shift, the logs and the form on
  screen; `SA.backup.recover()` puts back at start whatever the database no longer has. A report deleted with Hapus
  loses its copy first. Copies stay 3 days after the export, 14 days at most. Never name that cache `superapp-laporan-…`:
  sw.js clears those. The old wt-surveillance, arrow-pwa and rowpowerline clear every cache of the site when THEY update;
  the copies are then made again 4 s after the next start.
- **Opened again too soon** ("Gagal memulai: Internal error opening backing store", team screen): tried again for 3 s.
- **A shift is its post, shift and date, not its id** (`shiftKey`, `inShift`). Ubah to another shift and back made a new
  session id, and every check already sent vanished from the timeline and the shift report though it was still in the
  database. `knownSession` gives back the earlier session (prefs `pastSessions:<team>`, 15 each) with its partner marks
  and KM awal; `loadSessionRecords` reads by shift, so phones already split are whole again without rewriting a report.
- **The form on screen is kept until Simpan** (`saveForm` / `reopenForm`, notes `form` + `formPhotos` in the second copy): Android ends the
  app behind the camera or WhatsApp. Reopened at the next start for 10 hours, same shift only. `db.add(record, form)`
  notes the form's uid with the report in ONE transaction, so a form saved twice gives one report (`savedForms`).
- **One unreadable report no longer empties the list** (`readAll` in db.js): read one by one, the bad one left out and
  counted on the version line.
- **One damaged photo no longer stops the Excel** (`photoBytes` in xlsx.js): tried twice, then its thumbnail, then a
  grey "Foto tidak terbaca di HP"; the export says how many.
- **One save per form** (`state.saving`): typing during "Menyimpan…" re-opened the button.
- Writes ask for `durability: 'strict'` (Chrome 121+ no longer does so by itself); canvases are released after each photo;
  pulling down no longer reloads the app.
- **Version line and Excel header** now also say `N× mati sendiri (7 hari, M saat kamera)`, `N laporan dipulihkan`,
  `N laporan tidak terbaca` and `penyimpanan belum dikunci`, beside `data HP sejak`. What it cannot prevent: the browser's storage wiped whole
  (cleaner app, "hapus data", uninstall). `data HP sejak` shows it; the way back is the office tool's Laporan Manual tab.

## v66 (2026-12-15) — one start date for the v65 rules

- `SA.RULES_FROM` in js/options.js (`'2026-12-16'`) starts all of v65 at once: camera only, patrol order and skip,
  missed hourly check, mirror, WT photo slots, "-" is no reason. `SA.rulesOn(draft)` reads the report's
  **shift date** (WT, SECWAN, Manajemen: the day). Malam starts at 00:00, so the rules start at midnight; a Sore
  crew of the day before finishes its shift on the old rules.
- Before it: Galeri is back beside Kamera, no mirror / Tidak dilakukan / lewati, every patrol point open.
- `SA.PATROL.SEQUENCE_FROM` follows it. WT order stays off (`SA.WT.SEQUENCE_FROM` is empty).
- Not dated: the patrol lists' route order and numbers (display only).

## v65 (2026-12-12) — rekonsiliasi 10 Dec 2026

- **Camera only.** The gallery button is gone; a photo whose EXIF or file time is over 5 minutes old is refused
  ("Foto ini diambil pukul HH:MM, bukan sekarang ...") -- `PHOTO_MAX_AGE` in app.js.
- **Patroli jalur in order.** From `SA.PATROL.SEQUENCE_FROM` (2026-12-14) a patrol's points open one at a time:
  either end first, out then back (pass 2 in reverse); `sites` open co-located points together.
  `SA.patrolRecords.allowed()`. A point that cannot be reached is **skipped**: a reason (`SKIP_REASONS`), a real
  note and a photo; it is a guard tour row with Dilewati = Ya, never a check, and its reason pre-fills the end
  report's justification. The lists were put in route order by KP (P2, P3, P6, P7 changed; P1, P4, P5, P8 as
  they were) -- Billy had no official order: **confirm with the crews**.
- **WT in order.** From `SA.WT.SEQUENCE_FROM` (2026-12-14) a KP more than `KP_STEP_MAX` (150 m) from the team's
  last KP that day needs a skip (reason + photo, KP from--to). Sees this phone's records only.
- **Missed hourly check.** Security can save an hour as "Tidak dilakukan" with a reason (`MISSED_REASONS`), a real
  note and a photo: Pengecekan gets Dilakukan / Kendala, the shift report "Tidak Dilakukan (foto)".
- **Mirror** (screening) on access control: Aman / Ada temuan / Tidak dilakukan (tanpa kendaraan), required.
- **WT damage photo slots**: KP 1--3, then one named slot per damaged / missing asset counted.
- **"-" is no reason**: `SA.realReason` (3+ letters or digits) on every justification, skip and missed note.
- WT twice a day is **on hold** until confirmed.
- Office tool (laporan-tools, same day): skips and missed hours never count as checks; KPI 1 counts two passes
  from 1 Dec and takes skips / LDS as justifications; Lampiran shows every photo; WT asset table in two time
  frames; Screening group; photo column in the findings tables; KM consistency table; skipped-KP table.
- Review fixes (2026-12-13, still v65 -- not uploaded yet): a skip's or a missed hour's reason and note are asked
  **before the photo** (they are printed and sealed on it); a missed-hour note hidden by switching back is cleared.
  Design: a choice that reports a problem (Tidak dilakukan, lewati, mirror Ada temuan) turns **amber**, not the
  success green; patrol points carry their **route number** (the list sent to the crews on 13 Dec) on the home
  card and in the guard tour list; the point open now has a green bar, locked ones stay readable (55 %).

## v69 (2026-12-16) — the crews' own checkpoint order

`SA.PATROL.checkpointLists` in js/patrol-options.js: a patrol's whole list replaced from a shift date (2026-12-16); a
shift before keeps its old list, in the app and in the office tool (`rekap_harian.checkpoints_on`, the same entries).

- PATROL 6 (North, from Billy): 16 points instead of 23. Gone: the three titik rawan and Control Box KP 12+300, 12+350,
  12+500 (Seg 8) and 3+950 (Seg 9).
- PATROL 5 (North, from Billy): Jl. Arjuna before TP 021, KP 27+000, then Batang HO.
- PATROL 2: 04-SBV-001 A and B before KP 17+500, as driven in 41 shifts of 1-14 December.
- PATROL 1, 3, 4: the order stays; their shifts already follow it. The South has not confirmed. PATROL 7, 8: agreed.

**Upload v69**: js/patrol-options.js, js/app.js, sw.js on top of v68; from an older version the whole folder (index.html,
styles.css, sw.js, js). Tested: every patrol walked through both passes in any order the lock allows, also with the update
arriving in the middle of a shift; stress test 24 of 24 (`hasil/v69a_run.txt`).

## v70 (2026-12-16) — Patrol 3's order, and no patrol report without a photo

- PATROL 3 in `checkpointLists` from the 16 December shift: 05-PR-001, 03-SBV-001, KP 9+200, 05-PL-001, Control Box
  KP 25+300, 03-SBV-002 A. The same six points.
- PATROL 5: KP 27+000 (7) before TP 021 (8), from the same shift, as its crews drive it.
- `photoRule`: every Patrol report needs at least one photo before Simpan (LDS still four). In Akhir Shift the KM
  awal photo comes along by itself and a photo of the KM akhir is required. The other teams are unchanged.

**Upload v70**: js/patrol-options.js, js/app.js, sw.js on top of v69. Stress test: `hasil/v70a_run.txt`, scenario 25 is new.

## v71 (2026-12-16) — Kembali the right way after a list change in the middle of a shift

v70 changed Patrol 3's first point. A shift begun on v69 at the old first point (now no. 4) was read as begun at the far
end, so Kembali opened no. 1 only. `allowed()` now sees that such a shift did not start at an end of the list: going out,
every point left is open; coming back starts where going out stopped. A shift begun on the new list is unchanged.

**Upload v71**: js/patrol-records.js, js/app.js, sw.js on top of v70. Checked with every patrol, every moment of updating,
both ways (542 runs); in Chrome only scenarios 2 and 25 (a quick fix, the full stress test was not run).
**When a list changes again: check the direction of Kembali for a shift under way, not only that it can be finished.**

## v72 (2026-12-16) — no hourly check without a photo

Pengecekan (Security) needs at least one photo before Simpan. Guard Tour (one, v70) and the WT KP report (three) already
did; so the three main reports are all locked. "Tandai" for an hour a partner sent is not a report and stays as it was.
The Akhir Shift form's hint says the KM akhir photo is required.

**Upload v72**: index.html, sw.js, js/app.js on top of v71. Stress scenario 26 is new.

## v73 (2026-12-16) — the gallery back for Security Perkantoran and Manajemen

- `SA.galleryOn(draft)` in js/options.js: Galeri beside Kamera on every report of teams `office` and `mgmt` (both write
  after the work is done). Every other team stays camera only, also Security's Giat / MWT / Visit, which shares the form.
- A gallery photo is stamped with its own EXIF time and place, plus "Dari galeri". Without a time of its own (WhatsApp
  strips it) the stamp says "Dari galeri, waktu foto tidak diketahui" and Waktu Foto in the Excel is empty. The file's
  date is no longer used: that is when the picture was saved to the phone.
- Screening Personil: Perusahaan is optional for everyone, Keperluan for User and Mitra (they work there). A Tamu coming
  in still says why. An empty one has no line in the caption.
- The seal of a gallery photo has the fact `GALERI` at the end.

**Upload v73**: index.html, sw.js, js/app.js, js/options.js, js/exif.js on top of v72. Stress scenario 27 is new.

## v74 (2026-12-16) — a camera inside the app, for phones short of memory

A Patrol phone showed Chrome's "Tidak dapat menyelesaikan operasi sebelumnya karena sisa memori sedikit": Android ended
Chrome while the phone's camera app was open. The form came back (v67), the new picture did not, and with photos required
such a phone cannot send.

- `js/camera.js`: "Kamera di aplikasi" beside the normal button (an icon on the named slots). Live view, flash where the
  phone offers it, Ulangi / Pakai foto, Android's Back closes it. One 1600 px frame, so no full-size photo in memory. It
  can only be taken now: a camera photo like any other, same stamp and seal.
- Only on a phone where it happened: the mark `kameraKeluar` (backup.js store) is set when the camera app opens and
  cleared when the app is back; still there at the next start = it ended there. Also any earlier crash note
  "saat kamera". Then it stays on that phone (pref `inAppCamera`).
- By hand: open the app's address once with `?kamera=1` (on) or `?kamera=0` (off).
- The crash note in localStorage reaches the disk seconds late, so it cannot be the only sign (found by scenario 28).

**Upload v74**: index.html, styles.css, sw.js, js/app.js and the NEW js/camera.js on top of v73. Stress scenarios 28, 29.

## v75 (2026-12-16) — the in-app camera on every phone

Billy: "activate kamera di aplikasi by default". The button stands beside the normal camera on every phone that has one; the
detection of v74 (`kameraKeluar`) is gone. `?kamera=0` hides it on a phone, `?kamera=1` shows it again.

A photo taken with the phone held sideways came out lying on its side in v74 (Patrol 7, 16 Dec 11:46): the app is locked
upright. The in-app camera now reads gravity (devicemotion) and turns the picture; "Putar" turns it by hand.

Patrol 8 may use the gallery on all its reports (`SA.GALLERY_PATROLS` in js/options.js; logistical problem). Its gallery
photos carry "Dari galeri" and their own time or none, as in v73. The other patrols stay camera only.

**Upload v75**: index.html, sw.js, styles.css, js/app.js, js/camera.js, js/options.js on top of v74.

## v76 (2026-12-16) — Security Officer: photo first; optional goods and photos; selfie

Asked for by the Security Officers, so that nobody is held up at the gate.

- **Photo first**, on every Security Officer report (`photoFirst` in app.js; the other teams are as before). The photos
  stand above the form and the camera is open from the start; "Simpan & kirim" stays shut until everything required is there.
  What is printed on the photo is not known yet at that moment, so each photo keeps a clean copy (`photo.clean`, in the
  form's own storage only, never in the report) and is stamped again at Simpan (`stampAgain`). The time, coordinates and
  address stay those of the photo. The seal is then computed over the clean copy.
- **Access Control Barang**: goods (text and photo) and Cargo Manifest (number and photo) are optional. Required: the photo of
  the plate, or of the carrier when Dijinjing. A goods line that was begun needs its name and number. The caption says
  "Barang sesuai Cargo Manifest" only when there is a number or a photo of it.
- **Access Control Kendaraan**: required photo Plat Nomor; optional Pengecekan Kendaraan (new) and Pengecekan Kolong (Mirror).
  The mirror's result is still asked. The mirror keeps slot 1, the new photo is slot 2, so older reports line up.
- Named photos can be missing, so the Excel puts each under its own slot, not by its place in the list (sheets.js).
- **Selfie** in "Kamera di aplikasi", for every team: the preview is a mirror, the stored photo is not. Every opening starts
  with the back camera.

- **Review before upload**: the form is locked while saving (`lockForm`): stamping again takes seconds, and leaving the
  form meanwhile saved a check without its photos. Signature, sealed facts and printed lines are read at one moment.

**Upload v76**: index.html, sw.js, styles.css, js/app.js, js/camera.js, js/options.js, js/photo.js, js/sec-caption.js,
js/seal.js, js/sheets.js on top of v75. Stress scenarios 30, 31 and 32 are new.

## v77 (2026-12-16) — Access Control: convoys, and several photos per item

- **Several photos per item** on Access Control Barang and Kendaraan: up to `PHOTOS_PER_ITEM` (5) each, `PHOTOS_PER_REPORT`
  (30) in all. Each thumbnail has its own ×. A new photo is added; it used to replace the old one. WT slots are as before.
- **Convoy**: "+ Tambah kendaraan (konvoi)", up to `CONVOY_MAX` (10). One tab per car. Shared: Arah and Pukul (Barang also
  Dari, Menuju, ACC). Everything else and the photos are per car (`CONVOY`, `draft.cars`, `photo.car` in app.js). A new
  car copies Perusahaan and Keperluan of the one before it. The same plate twice is refused.
- **One record per car**, tied by `record.convoy` {id, no, of}: the counts, findings, Riwayat and Excel stay per car. One
  WhatsApp message for all of them (`SA.secCaption.convoy`); "Kirim" on any of them in Riwayat sends the whole convoy.
- Saved whole or not at all: `SA.db.addAll` writes them in one transaction. The second copies are written one by one
  before that, so `backup.recover` leaves out a convoy of which only a part was copied (the form is still there then).
- **Excel**: new column Konvoi ("konvoi 2/3"). A second photo of an item has its column after the fixed ones ("Foto Plat
  Nomor Kendaraan 2"), only when one is there.
- **Sending**: Chrome shares at most 10 files at a time, so more photos go in parts ("Kirim foto 1–10 dari 12"), the caption
  with the first. Every report is like that now. It is marked as sent after the last part.

**Upload v77** (contains v76), on top of v75: index.html, sw.js, styles.css, js/app.js, js/backup.js, js/camera.js, js/db.js,
js/options.js, js/photo.js, js/seal.js, js/sec-caption.js, js/sec-records.js, js/sheets.js (13 files). Stress scenarios 33–35.

## v78 (2026-12-16) — Patrol 7 in its crew's order

- From shifts dated 2026-12-17: KP 16+500 (titik rawan) is the second point, before SBV 003 and Tie In Sintong GS. The list
  of the crew, passed on by Billy. A shift dated before keeps the old order (`checkpointLists` in patrol-options.js).

**Upload v78**, on top of v77: sw.js, js/app.js, js/patrol-options.js.

## v79 (2026-12-17) — Riwayat: one month at a time, and several reports deleted at once

- **Bulan**: the list shows every month or one of them, with the number of reports in each (by the report's own date).
- **Pilih**: the cards get a tick box; **Pilih semua** ticks what can safely go in the month shown, **Hapus n laporan** deletes it.
- "Pilih semua" leaves out (`safeToDelete`): the running shift's reports, those not in an Excel yet, and findings still Open
  (30 days, as in Export). They can be ticked by hand; the question then says what is lost, and asks twice when a report is
  not in an Excel. Only the team on the screen. The second copy goes too; the deletions are in the data log.

**Upload v79** (contains v78), on top of v77 or v78: sw.js, index.html, styles.css, js/app.js, js/patrol-options.js (5 files).
Stress scenario 36.

## v80 (2026-12-18) — Reports gone from the phone; TBM and Housekeeping

The case: DSP, 17 Dec, PAGI. A Giat of 09:15 was in the WhatsApp group but not in the Excel nor on the phone. The Excel says
"data HP sejak 2026-12-17 11:14 · penyimpanan belum dikunci": the storage it was made from began, empty, two hours after that
Giat. Either the browser had thrown it away (IndexedDB and Cache Storage go together when a phone is short of storage and the
site's is not locked), or the Giat was written in another browser. The report itself had been saved.

- **Trace** (`js/backup.js`): the last 3 days' reports also in localStorage, which that clean-up leaves alone: all the text, and
  the 200 px picture of each photo; at most 2.5 million characters, the oldest go first. Used only when the database is found
  new. Restored photos are small (`small: true`; the Excel screen says how many). "Hapus data" still takes everything.
- **Kunci sekarang**: shown while the browser has not locked the storage. Offers the home-screen icon, then asks for
  notifications: what Chrome goes by. The app sends none.
- **Late warning**: storage that began more than an hour into the shift is said on the screen, with what to do.
- **Pengecekan**: an hour more than 15 minutes ahead is asked about and filed under the hour it is; a second one for the same
  hour is asked about. (DSP, 16 Dec: the 05:03 check was saved as 06:00.)
- Leaving a form with only text in it is asked about; so is a Giat, kejadian or screening without a photo.
- **Excel**: a shift exported before and added to since goes into the new file whole, not only its later reports.
- A photo the phone had no memory for says so, and long messages stay longer.
- Jenis kegiatan: TBM and Housekeeping, at the posts and for the Manajemen. "Yang hadir" is required for MWT and Visit only.

**Upload v80**, on top of v79: sw.js, index.html, styles.css, js/app.js, js/backup.js, js/db.js, js/options.js, js/photo.js
(8 files). Stress scenarios 37–41. Code review 19 Dec: seven findings, all fixed before the upload.
