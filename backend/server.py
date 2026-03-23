"""
CampusNav Backend — Sathyabama Institute of Science and Technology
Flask + SQLite REST API  |  Port 4000
"""

from flask import Flask, request, jsonify, send_from_directory, send_file
from flask import abort
import sqlite3, uuid, hashlib, json, os, re
from datetime import datetime, date
from functools import wraps

# ── Config ──────────────────────────────────────────────────────────────────
BASE_DIR    = os.path.dirname(os.path.abspath(__file__))
FRONTEND    = os.path.join(BASE_DIR, "..", "frontend")
DB_PATH     = os.path.join(BASE_DIR, "campusnav.db")
ADMIN_TOKEN = "campusnav-admin-2025"          # change in production
ADMIN_PASS  = hashlib.sha256(b"admin123").hexdigest()

BLOCK_LIMITS = {
    "Admin Block": 50, "IT Block": 80, "CSE Department": 80,
    "ECE Department": 80, "Library": 60, "Canteen": 100,
    "Auditorium": 200, "Boys Hostel": 150, "Girls Hostel": 150,
    "Sports Complex": 120, "Medical Center": 30, "Main Gate": 999,
}

app = Flask(__name__, static_folder=FRONTEND, static_url_path="")

# ── CORS (allow all origins for local dev) ──────────────────────────────────
@app.after_request
def cors(resp):
    resp.headers["Access-Control-Allow-Origin"]  = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, x-admin-token"
    resp.headers["Access-Control-Allow-Methods"] = "GET,POST,PATCH,PUT,DELETE,OPTIONS"
    return resp

@app.route("/", defaults={"path": ""}, methods=["OPTIONS"])
@app.route("/<path:path>", methods=["OPTIONS"])
def options(_path=""):
    return "", 204

# ── Database ─────────────────────────────────────────────────────────────────
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn

def init_db():
    with get_db() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS visitors (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            name          TEXT    NOT NULL,
            phone         TEXT    NOT NULL,
            block         TEXT    NOT NULL DEFAULT 'Main Gate',
            pass_code     TEXT    UNIQUE,
            photo_data    TEXT,
            arrival_time  TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
            exit_time     TEXT,
            rating        INTEGER,
            feedback      TEXT,
            is_frequent   INTEGER DEFAULT 0,
            pre_reg_token TEXT
        );

        CREATE TABLE IF NOT EXISTS announcements (
            id      INTEGER PRIMARY KEY AUTOINCREMENT,
            title   TEXT NOT NULL,
            body    TEXT NOT NULL,
            type    TEXT DEFAULT 'info',
            pinned  INTEGER DEFAULT 0,
            ts      TEXT DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS pre_registrations (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            token     TEXT UNIQUE,
            name      TEXT,
            phone     TEXT,
            block     TEXT,
            host      TEXT,
            visit_date TEXT,
            used      INTEGER DEFAULT 0,
            created   TEXT DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS block_capacity (
            block    TEXT PRIMARY KEY,
            max_cap  INTEGER DEFAULT 50
        );
        """)

        # Seed capacity table
        for block, cap in BLOCK_LIMITS.items():
            db.execute(
                "INSERT OR IGNORE INTO block_capacity (block, max_cap) VALUES (?,?)",
                (block, cap)
            )

        # Seed sample announcements if empty
        count = db.execute("SELECT COUNT(*) FROM announcements").fetchone()[0]
        if count == 0:
            db.executemany(
                "INSERT INTO announcements (title, body, type, pinned) VALUES (?,?,?,?)",
                [
                    ("Campus Wi-Fi Upgrade", "All academic blocks will have upgraded Wi-Fi from 6 AM–8 AM tomorrow.", "info", 1),
                    ("Tech Symposium 2025",  "Inter-department Tech Symposium on 28 March. Register at the Admin Block.", "event", 0),
                    ("Library Timings",      "Library open 8 AM – 9 PM on weekdays, 9 AM – 5 PM on weekends.", "info", 0),
                ]
            )

        db.commit()

# ── Auth helper ──────────────────────────────────────────────────────────────
def require_admin(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.headers.get("x-admin-token", "")
        if token != ADMIN_TOKEN:
            return jsonify({"error": "Unauthorized"}), 401
        return f(*args, **kwargs)
    return decorated

def gen_pass_code():
    return "CV-" + uuid.uuid4().hex[:6].upper()

def row_to_dict(row):
    return dict(row) if row else None

# ── Admin Auth ───────────────────────────────────────────────────────────────
@app.route("/api/auth/login", methods=["POST"])
def login():
    data     = request.get_json(force=True) or {}
    password = data.get("password", "")
    if hashlib.sha256(password.encode()).hexdigest() == ADMIN_PASS:
        return jsonify({"token": ADMIN_TOKEN, "ok": True})
    return jsonify({"error": "Invalid password"}), 401

# ── Visitors ─────────────────────────────────────────────────────────────────
@app.route("/api/visitors", methods=["GET"])
@require_admin
def list_visitors():
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM visitors ORDER BY arrival_time DESC"
        ).fetchall()
    return jsonify([row_to_dict(r) for r in rows])

@app.route("/api/visitors", methods=["POST"])
def register_visitor():
    data  = request.get_json(force=True) or {}
    name  = (data.get("name") or "").strip()
    phone = (data.get("phone") or "").strip()
    block = (data.get("block") or "Main Gate").strip()
    photo = data.get("photoData")

    if not name or not phone:
        return jsonify({"error": "Name and phone are required"}), 400

    with get_db() as db:
        # Check capacity
        limit_row = db.execute(
            "SELECT max_cap FROM block_capacity WHERE block=?", (block,)
        ).fetchone()
        limit = limit_row["max_cap"] if limit_row else BLOCK_LIMITS.get(block, 50)
        current = db.execute(
            "SELECT COUNT(*) as c FROM visitors WHERE block=? AND exit_time IS NULL",
            (block,)
        ).fetchone()["c"]
        if current >= limit:
            return jsonify({"error": f"{block} is at full capacity ({limit}). Please wait or choose another block.", "full": True}), 409

        # Frequent visitor check
        prev_count = db.execute(
            "SELECT COUNT(*) as c FROM visitors WHERE phone=?", (phone,)
        ).fetchone()["c"]
        is_frequent = 1 if prev_count >= 2 else 0

        pass_code = gen_pass_code()
        cur = db.execute(
            """INSERT INTO visitors (name, phone, block, pass_code, photo_data, is_frequent)
               VALUES (?,?,?,?,?,?)""",
            (name, phone, block, pass_code, photo, is_frequent)
        )
        db.commit()
        new_id = cur.lastrowid

    return jsonify({
        "id": new_id, "passCode": pass_code,
        "isFrequent": bool(is_frequent),
        "message": f"Welcome, {name}! Checked in at {block}."
    }), 201

@app.route("/api/visitors/<int:vid>/exit", methods=["PATCH"])
@require_admin
def exit_visitor(vid):
    with get_db() as db:
        row = db.execute("SELECT * FROM visitors WHERE id=?", (vid,)).fetchone()
        if not row:
            return jsonify({"error": "Visitor not found"}), 404
        if row["exit_time"]:
            return jsonify({"error": "Already exited"}), 400
        db.execute(
            "UPDATE visitors SET exit_time=datetime('now','localtime') WHERE id=?", (vid,)
        )
        db.commit()
    return jsonify({"ok": True, "message": "Visitor exited."})

@app.route("/api/visitors/<int:vid>/feedback", methods=["PATCH"])
def visitor_feedback(vid):
    data   = request.get_json(force=True) or {}
    rating = data.get("rating")
    fb     = data.get("feedback", "")
    with get_db() as db:
        db.execute(
            "UPDATE visitors SET rating=?, feedback=? WHERE id=?",
            (rating, fb, vid)
        )
        db.commit()
    return jsonify({"ok": True})

# ── Dashboard summary ─────────────────────────────────────────────────────────
@app.route("/api/visitors/dashboard", methods=["GET"])
def dashboard():
    with get_db() as db:
        today = date.today().isoformat()
        total  = db.execute("SELECT COUNT(*) as c FROM visitors WHERE date(arrival_time)=?", (today,)).fetchone()["c"]
        inside = db.execute("SELECT COUNT(*) as c FROM visitors WHERE exit_time IS NULL", ).fetchone()["c"]
        exited = db.execute("SELECT COUNT(*) as c FROM visitors WHERE exit_time IS NOT NULL AND date(arrival_time)=?", (today,)).fetchone()["c"]
        freq   = db.execute("SELECT COUNT(DISTINCT phone) as c FROM visitors GROUP BY phone HAVING COUNT(*)>=3").fetchall()
        pop_row = db.execute(
            "SELECT block, COUNT(*) as c FROM visitors WHERE date(arrival_time)=? GROUP BY block ORDER BY c DESC LIMIT 1",
            (today,)
        ).fetchone()
        avg_rating = db.execute("SELECT AVG(rating) as r FROM visitors WHERE rating IS NOT NULL").fetchone()["r"]
    return jsonify({
        "totalVisitors":  total,
        "insideVisitors": inside,
        "exitedToday":    exited,
        "popularBlock":   pop_row["block"] if pop_row else "-",
        "frequentVisitors": len(freq),
        "avgRating": round(avg_rating, 1) if avg_rating else None
    })

# ── Visitors by block (for heatmap / guard) ──────────────────────────────────
@app.route("/api/visitors/by-block", methods=["GET"])
def by_block():
    with get_db() as db:
        rows = db.execute(
            """SELECT v.block, COUNT(*) as count, bc.max_cap as limit_
               FROM visitors v
               LEFT JOIN block_capacity bc ON bc.block=v.block
               WHERE v.exit_time IS NULL
               GROUP BY v.block"""
        ).fetchall()
    result = []
    for r in rows:
        result.append({
            "block": r["block"],
            "count": r["count"],
            "limit": r["limit_"] or BLOCK_LIMITS.get(r["block"], 50)
        })
    return jsonify(result)

# ── Capacity check ────────────────────────────────────────────────────────────
@app.route("/api/capacity/<block>", methods=["GET"])
def capacity(block):
    with get_db() as db:
        limit_row = db.execute(
            "SELECT max_cap FROM block_capacity WHERE block=?", (block,)
        ).fetchone()
        limit = limit_row["max_cap"] if limit_row else BLOCK_LIMITS.get(block, 50)
        current = db.execute(
            "SELECT COUNT(*) as c FROM visitors WHERE block=? AND exit_time IS NULL",
            (block,)
        ).fetchone()["c"]
    return jsonify({"block": block, "current": current, "limit": limit, "full": current >= limit})

# ── Announcements ─────────────────────────────────────────────────────────────
@app.route("/api/announcements", methods=["GET"])
def get_announcements():
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM announcements ORDER BY pinned DESC, ts DESC"
        ).fetchall()
    return jsonify([row_to_dict(r) for r in rows])

@app.route("/api/announcements", methods=["POST"])
@require_admin
def add_announcement():
    data = request.get_json(force=True) or {}
    with get_db() as db:
        db.execute(
            "INSERT INTO announcements (title, body, type, pinned) VALUES (?,?,?,?)",
            (data.get("title",""), data.get("body",""), data.get("type","info"), int(data.get("pinned",0)))
        )
        db.commit()
    return jsonify({"ok": True}), 201

@app.route("/api/announcements/<int:aid>", methods=["DELETE"])
@require_admin
def del_announcement(aid):
    with get_db() as db:
        db.execute("DELETE FROM announcements WHERE id=?", (aid,))
        db.commit()
    return jsonify({"ok": True})

# ── Pre-registration ──────────────────────────────────────────────────────────
@app.route("/api/pre-register", methods=["POST"])
def pre_register():
    data  = request.get_json(force=True) or {}
    token = uuid.uuid4().hex[:10].upper()
    with get_db() as db:
        db.execute(
            """INSERT INTO pre_registrations (token, name, phone, block, host, visit_date)
               VALUES (?,?,?,?,?,?)""",
            (token, data.get("name",""), data.get("phone",""),
             data.get("block","Main Gate"), data.get("host",""), data.get("visitDate",""))
        )
        db.commit()
    return jsonify({"token": token, "checkinUrl": f"/frontend/checkin.html?token={token}"})

@app.route("/api/pre-register/<token>", methods=["GET"])
def get_pre_reg(token):
    with get_db() as db:
        row = db.execute(
            "SELECT * FROM pre_registrations WHERE token=?", (token,)
        ).fetchone()
    if not row:
        return jsonify({"error": "Token not found"}), 404
    return jsonify(row_to_dict(row))

@app.route("/api/pre-register/<token>/use", methods=["PATCH"])
def use_pre_reg(token):
    with get_db() as db:
        db.execute("UPDATE pre_registrations SET used=1 WHERE token=?", (token,))
        db.commit()
    return jsonify({"ok": True})

# ── Static frontend files ─────────────────────────────────────────────────────
@app.route("/")
def index():
    return send_file(os.path.join(FRONTEND, "index.html"))

@app.route("/frontend/<path:path>")
def frontend_files(path):
    return send_from_directory(FRONTEND, path)

# ── Health check ──────────────────────────────────────────────────────────────
@app.route("/api/health")
def health():
    return jsonify({"status": "ok", "time": datetime.now().isoformat(), "server": "CampusNav v4"})

# ── Boot ──────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    init_db()
    print("\n✅  CampusNav backend running on http://localhost:4000\n")
    app.run(host="0.0.0.0", port=4000, debug=False)
