# CampusNav v4 — Sathyabama IST
### Smart Campus Navigation & Visitor Management System

---

## 🚀 Quick Start

### Prerequisites
- Python 3.8+ installed
- Flask (`pip install flask`)

### Run the server
```bash
# Option 1: Use the startup script
chmod +x start.sh
./start.sh

# Option 2: Run directly
cd backend
python3 server.py
```

Then open **http://localhost:4000** in your browser.

---

## 📁 Project Structure

```
campusnav/
├── backend/
│   └── server.py          ← Flask REST API + SQLite
├── frontend/
│   ├── index.html          ← Main app (GPS map + visitor management)
│   ├── home.html           ← Landing page
│   ├── login.html          ← Admin login
│   ├── admin.html          ← Admin dashboard
│   ├── checkin.html        ← Visitor check-in (linked from QR codes)
│   ├── guard.html          ← Guard / security view
│   ├── script.js           ← All JS (GPS, map, API calls)
│   └── style.css           ← Complete stylesheet
└── start.sh                ← Startup script
```

---

## 🌐 Pages

| URL | Description |
|-----|-------------|
| `http://localhost:4000` | Main navigation + visitor management |
| `http://localhost:4000/frontend/home.html` | Landing page |
| `http://localhost:4000/frontend/checkin.html?block=IT Block` | Visitor check-in (QR destination) |
| `http://localhost:4000/frontend/guard.html` | Guard view (block occupancy) |
| `http://localhost:4000/frontend/login.html` | Admin login |
| `http://localhost:4000/frontend/admin.html` | Admin dashboard |

---

## 🗺️ GPS & Map Features

- **Real GPS coordinates** for all Sathyabama IST buildings
- **Live user location** via browser Geolocation API
- **Routing** drawn on map (straight-line with OSRM ready)
- **Building markers** with live visitor count + color-coded occupancy
- **Google Maps button** — opens campus in Google Maps
- **Block popups** include "Open in Google Maps" link per building
- **SOS** — captures GPS coordinates and links to Google Maps

---

## 🔌 REST API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Server health check |
| POST | `/api/auth/login` | Admin login → token |
| GET | `/api/visitors` | List all visitors (admin) |
| POST | `/api/visitors` | Register visitor |
| PATCH | `/api/visitors/:id/exit` | Mark visitor as exited (admin) |
| PATCH | `/api/visitors/:id/feedback` | Submit rating + feedback |
| GET | `/api/visitors/dashboard` | Today's stats |
| GET | `/api/visitors/by-block` | Live occupancy per block |
| GET | `/api/capacity/:block` | Capacity check |
| GET | `/api/announcements` | List announcements |
| POST | `/api/announcements` | Add announcement (admin) |
| DELETE | `/api/announcements/:id` | Delete announcement (admin) |
| POST | `/api/pre-register` | Pre-register a visitor |
| GET | `/api/pre-register/:token` | Get pre-registration |

---

## 🔐 Admin Access

- Default password: **admin123**
- Change `ADMIN_PASS` in `backend/server.py` (SHA-256 hash)
- Token stored in `localStorage` as `adminToken`

---

## 📦 Dependencies

### Backend
- Python 3.8+
- Flask
- SQLite (built-in)

### Frontend (CDN — no install needed)
- [Leaflet.js](https://leafletjs.com) — Interactive maps
- [OpenStreetMap](https://www.openstreetmap.org) — Map tiles
- [node-qrcode](https://github.com/soldair/node-qrcode) — QR generation
- [html5-qrcode](https://github.com/mebjas/html5-qrcode) — QR scanner
- [Font Awesome](https://fontawesome.com) — Icons
- [Google Fonts](https://fonts.google.com) — DM Sans, Space Mono
- [Chart.js](https://www.chartjs.org) — Admin charts

---

## 🗺️ Map Credits

- **Map tiles & data**: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- **Map library**: [Leaflet.js](https://leafletjs.com) (BSD 2-Clause)
- **Google Maps**: [Google Maps Platform](https://maps.google.com) (external links only)

---

## 🏫 Campus Buildings (GPS)

| Building | Lat | Lng |
|----------|-----|-----|
| Main Gate | 12.8733 | 80.2209 |
| Admin Block | 12.8736 | 80.2212 |
| IT Block | 12.8740 | 80.2218 |
| CSE Department | 12.8742 | 80.2215 |
| ECE Department | 12.8738 | 80.2220 |
| Library | 12.8744 | 80.2210 |
| Canteen | 12.8737 | 80.2225 |
| Auditorium | 12.8745 | 80.2218 |
| Boys Hostel | 12.8728 | 80.2230 |
| Girls Hostel | 12.8726 | 80.2205 |
| Sports Complex | 12.8730 | 80.2235 |
| Medical Center | 12.8735 | 80.2207 |

---

*Built for Sathyabama Institute of Science and Technology · CampusNav v4*
