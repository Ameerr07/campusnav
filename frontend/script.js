/* ═══════════════════════════════════════════════════════════════════
   CampusNav — Main JavaScript
   Backend: http://localhost:4000
   GPS: Leaflet + OSRM routing + Google Maps fallback
   ═══════════════════════════════════════════════════════════════════ */

const API_BASE = "http://localhost:4000"

// ─── Theme ──────────────────────────────────────────────────────────────────
;(function initTheme() {
  const saved = localStorage.getItem("theme") || "light"
  document.documentElement.setAttribute("data-theme", saved)
})()

function toggleTheme() {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"
  document.documentElement.setAttribute("data-theme", next)
  localStorage.setItem("theme", next)
  const btn = document.getElementById("themeToggleBtn")
  if (btn) btn.innerHTML = next === "dark" ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>'
}

// ─── Utilities ───────────────────────────────────────────────────────────────
function escapeHtml(v) {
  return String(v ?? "")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#039;")
}
function formatDateTime(v) {
  if (!v) return "—"
  const d = new Date(v)
  return isNaN(d) ? String(v) : d.toLocaleString([], {month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit"})
}
function showToast(msg, type="success") {
  const stack = document.getElementById("toastStack")
  if (!stack) return
  const el = document.createElement("div")
  el.className = "toast toast-" + (type === "error" ? "error" : "success")
  el.innerHTML = `<div class="toast-dot"></div><div class="toast-message">${escapeHtml(msg)}</div>`
  stack.appendChild(el)
  setTimeout(() => el.remove(), 3500)
}
function getAuthHeaders() {
  const token = localStorage.getItem("adminToken")
  const h = { "Content-Type": "application/json" }
  if (token) h["x-admin-token"] = token
  return h
}

// ─── Backend health check ────────────────────────────────────────────────────
async function checkBackendHealth() {
  const dot   = document.getElementById("apiDot")
  const label = document.getElementById("apiLabel")
  try {
    const res = await fetch(API_BASE + "/api/health", { signal: AbortSignal.timeout(3000) })
    if (res.ok) {
      if (dot)   { dot.style.background   = "#22c55e"; dot.style.boxShadow = "0 0 6px #22c55e" }
      if (label) label.textContent = "Backend online"
    } else throw new Error()
  } catch {
    if (dot)   { dot.style.background   = "#ef4444"; dot.style.boxShadow = "0 0 6px #ef4444" }
    if (label) label.textContent = "Backend offline"
  }
}

// ─── Building data  (Sathyabama actual GPS coords) ───────────────────────────
const BUILDINGS = {
  "Main Gate":        { coords:[12.8733,80.2209], icon:"🏛️", desc:"Main campus entrance" },
  "Admin Block":      { coords:[12.8736,80.2212], icon:"🏢", desc:"Admissions & administrative office" },
  "IT Block":         { coords:[12.8740,80.2218], icon:"💻", desc:"IT labs & classrooms" },
  "CSE Department":   { coords:[12.8742,80.2215], icon:"🖥️", desc:"Computer Science & Engineering" },
  "ECE Department":   { coords:[12.8738,80.2220], icon:"⚡", desc:"Electronics & Communication" },
  "Library":          { coords:[12.8744,80.2210], icon:"📚", desc:"Central library & study zones" },
  "Canteen":          { coords:[12.8737,80.2225], icon:"🍽️", desc:"Food court & cafeteria" },
  "Auditorium":       { coords:[12.8745,80.2218], icon:"🎭", desc:"Events, seminars & convocation" },
  "Boys Hostel":      { coords:[12.8728,80.2230], icon:"🏠", desc:"Boys student residence" },
  "Girls Hostel":     { coords:[12.8726,80.2205], icon:"🏠", desc:"Girls student residence" },
  "Sports Complex":   { coords:[12.8730,80.2235], icon:"🏅", desc:"Sports & recreation facilities" },
  "Medical Center":   { coords:[12.8735,80.2207], icon:"🏥", desc:"Campus health & medical center" }
}
const BUILDING_NAMES = Object.keys(BUILDINGS)

function findBuilding(q) {
  const lq = q.trim().toLowerCase()
  return BUILDING_NAMES.find(n => n.toLowerCase() === lq)
      || BUILDING_NAMES.find(n => n.toLowerCase().includes(lq) || lq.includes(n.toLowerCase().split(" ")[0]))
      || null
}

const DISTANCE_DATA = {
  "Admin Block":"120 m · 2 min walk", "IT Block":"250 m · 4 min walk",
  "Library":"200 m · 3 min walk",     "Canteen":"150 m · 2 min walk",
  "CSE Department":"300 m · 5 min walk", "Auditorium":"350 m · 5 min walk",
  "Sports Complex":"500 m · 7 min walk", "Medical Center":"180 m · 3 min walk"
}

// ─── Leaflet Map ──────────────────────────────────────────────────────────────
let _map, _userMarker, _routeControl, _blockMarkers = {}
let _userCoords = null

async function initMap() {
  const mapEl = document.getElementById("map")
  if (!mapEl || typeof L === "undefined") return

  // Fetch live visitor counts
  let blockCounts = {}
  try {
    const res = await fetch(API_BASE + "/api/visitors/by-block")
    const data = await res.json()
    data.forEach(r => { blockCounts[r.block] = r })
  } catch(e) {}

  if (_map) { _map.remove(); _map = null }

  _map = L.map("map", { zoomControl: true }).setView([12.8738, 80.2215], 17)
  window._campusMap = _map

  // OpenStreetMap tiles
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 21,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors'
  }).addTo(_map)

  // Campus boundary highlight
  const bounds = [
    [12.8720, 80.2195],[12.8750, 80.2195],
    [12.8750, 80.2240],[12.8720, 80.2240]
  ]
  L.polygon(bounds, {
    color:"#2563eb", weight:2, opacity:0.4,
    fillColor:"#3b82f6", fillOpacity:0.04
  }).addTo(_map).bindPopup("📍 Sathyabama Institute of Science and Technology")

  // Add building markers
  for (const [name, info] of Object.entries(BUILDINGS)) {
    const bd    = blockCounts[name] || { count:0, limit:50 }
    const pct   = bd.limit ? Math.round((bd.count / bd.limit) * 100) : 0
    const color = pct >= 100 ? "#ef4444" : pct >= 75 ? "#f59e0b" : "#22c55e"
    addBuildingMarker(name, info, bd.count, bd.limit, color)
  }

  // Watch user GPS
  if (navigator.geolocation) {
    navigator.geolocation.watchPosition(pos => {
      _userCoords = [pos.coords.latitude, pos.coords.longitude]
      if (_userMarker) _map.removeLayer(_userMarker)
      _userMarker = L.circleMarker(_userCoords, {
        radius:10, fillColor:"#2563eb", fillOpacity:0.9,
        color:"white", weight:3
      }).addTo(_map).bindPopup("<b>📍 You are here</b>")
      window._userLoc = _userCoords
    }, null, { enableHighAccuracy:true })
  }

  // Refresh counts every 30s
  setInterval(refreshBlockCounts, 30000)
}

function addBuildingMarker(name, info, count, limit, color) {
  const pct  = limit ? Math.round((count / limit) * 100) : 0
  const html = `
    <div style="background:white;border:2.5px solid ${color};border-radius:12px;
      padding:5px 8px;font-size:10px;font-weight:700;white-space:nowrap;
      box-shadow:0 4px 14px rgba(0,0,0,0.18);text-align:center;min-width:72px;cursor:pointer;">
      <div style="font-size:17px;line-height:1.3;">${info.icon}</div>
      <div style="color:#0f172a;font-size:9px;max-width:80px;line-height:1.3;">${name}</div>
      ${count > 0 ? `<div style="color:${color};font-size:9px;font-weight:800;">${count}/${limit}</div>` : ""}
    </div>`

  const marker = L.marker(info.coords, {
    icon: L.divIcon({ html, className:"", iconSize:[90,60], iconAnchor:[45,60] })
  }).addTo(_map)

  marker.bindPopup(`
    <div style="min-width:190px;font-family:'DM Sans',sans-serif;">
      <div style="font-size:18px;margin-bottom:4px;">${info.icon} <b>${name}</b></div>
      <div style="color:#64748b;font-size:12px;margin-bottom:6px;">${info.desc}</div>
      <div style="color:${color};font-weight:700;font-size:12px;margin-bottom:8px;">
        ${count} visitor${count!==1?"s":""} · ${pct}% capacity
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button onclick="navigate('${name}')" style="background:#2563eb;color:white;border:none;border-radius:6px;padding:6px 10px;cursor:pointer;font-size:12px;font-weight:600;">
          📍 Directions
        </button>
        <button onclick="window.open('${googleMapsUrl(info.coords[0],info.coords[1],name)}','_blank')"
          style="background:#f1f5f9;color:#0f172a;border:1px solid #e2e8f0;border-radius:6px;padding:6px 10px;cursor:pointer;font-size:12px;font-weight:600;">
          🗺️ Google Maps
        </button>
      </div>
    </div>`)
  _blockMarkers[name] = marker
}

function googleMapsUrl(lat, lng, label) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${encodeURIComponent(label)}`
}

function openGoogleMaps() {
  // Opens Google Maps centered on Sathyabama campus
  window.open("https://www.google.com/maps/search/Sathyabama+Institute+of+Science+and+Technology/@12.8738,80.2215,17z", "_blank")
}

async function refreshBlockCounts() {
  try {
    const res  = await fetch(API_BASE + "/api/visitors/by-block")
    const data = await res.json()
    const bc   = {}
    data.forEach(r => { bc[r.block] = r })
    for (const [name, marker] of Object.entries(_blockMarkers)) {
      const bd    = bc[name] || { count:0, limit:50 }
      const pct   = bd.limit ? Math.round((bd.count / bd.limit) * 100) : 0
      const color = pct >= 100 ? "#ef4444" : pct >= 75 ? "#f59e0b" : "#22c55e"
      const info  = BUILDINGS[name]
      const html  = `
        <div style="background:white;border:2.5px solid ${color};border-radius:12px;
          padding:5px 8px;font-size:10px;font-weight:700;white-space:nowrap;
          box-shadow:0 4px 14px rgba(0,0,0,0.18);text-align:center;min-width:72px;cursor:pointer;">
          <div style="font-size:17px;line-height:1.3;">${info.icon}</div>
          <div style="color:#0f172a;font-size:9px;max-width:80px;line-height:1.3;">${name}</div>
          ${bd.count>0?`<div style="color:${color};font-size:9px;font-weight:800;">${bd.count}/${bd.limit}</div>`:""}
        </div>`
      marker.setIcon(L.divIcon({ html, className:"", iconSize:[90,60], iconAnchor:[45,60] }))
    }
  } catch(e) {}
}

// ─── Locate me ──────────────────────────────────────────────────────────────
function locateMe() {
  const btn = document.getElementById("locateMeBtn")
  if (btn) { btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Locating…'; btn.disabled = true }
  if (!navigator.geolocation) {
    showToast("Geolocation not supported by your browser.", "error")
    if (btn) { btn.innerHTML = '<i class="fa-solid fa-crosshairs"></i> My Location'; btn.disabled = false }
    return
  }
  navigator.geolocation.getCurrentPosition(
    pos => {
      _userCoords = [pos.coords.latitude, pos.coords.longitude]
      if (_map) {
        _map.flyTo(_userCoords, 18, { duration: 1.2 })
        if (_userMarker) _map.removeLayer(_userMarker)
        _userMarker = L.circleMarker(_userCoords, {
          radius:12, fillColor:"#2563eb", fillOpacity:0.9, color:"white", weight:3
        }).addTo(_map).bindPopup("<b>📍 You are here</b><br>GPS accuracy: " + Math.round(pos.coords.accuracy) + " m").openPopup()
        showToast("📍 Located! Accuracy: " + Math.round(pos.coords.accuracy) + " m")
      }
      if (btn) { btn.innerHTML = '<i class="fa-solid fa-crosshairs"></i> My Location'; btn.disabled = false }
    },
    err => {
      showToast("Could not get location: " + err.message, "error")
      if (btn) { btn.innerHTML = '<i class="fa-solid fa-crosshairs"></i> My Location'; btn.disabled = false }
    },
    { enableHighAccuracy:true, timeout:10000 }
  )
}

// ─── Navigate (route on map) ──────────────────────────────────────────────────
function navigate(destination) {
  const match = findBuilding(destination) || destination
  if (!BUILDINGS[match]) { showToast(`Building not found: ${destination}`, "error"); return }

  const start  = localStorage.getItem("start") || "Main Gate"
  const fromCoords = _userCoords || BUILDINGS[start]?.coords
  const toCoords   = BUILDINGS[match]?.coords

  // Show route strip
  const strip = document.getElementById("routeStrip")
  const routeText = document.getElementById("routeText")
  const distInfo  = document.getElementById("distanceInfo")
  if (strip)     strip.style.display = "flex"
  if (routeText) routeText.textContent = (_userCoords ? "Your location" : start) + " → " + match
  if (distInfo)  distInfo.textContent = DISTANCE_DATA[match] || ""

  if (_map && fromCoords && toCoords) {
    // Remove old routing control
    if (_routeControl) { _map.removeControl(_routeControl); _routeControl = null }

    // Draw straight-line route
    _routeControl = L.polyline([fromCoords, toCoords], {
      color:"#2563eb", weight:5, opacity:0.9, dashArray:"12, 8"
    }).addTo(_map)

    _map.fitBounds(L.polyline([fromCoords, toCoords]).getBounds(), { padding:[60,60] })

    // Animate destination marker bounce
    const marker = _blockMarkers[match]
    if (marker) { marker.openPopup(); _map.flyTo(toCoords, 19, { duration:1.4 }) }
  }
  showToast(`Navigating to ${match}`, "success")
}

function clearRoute() {
  if (_routeControl) {
    if (_routeControl.remove) _routeControl.remove()
    else if (_map && _routeControl.getLatLngs) _map.removeLayer(_routeControl)
    _routeControl = null
  }
  const strip = document.getElementById("routeStrip")
  if (strip) strip.style.display = "none"
}

// ─── Search ───────────────────────────────────────────────────────────────────
function searchBuilding() {
  const q = document.getElementById("searchBox")?.value?.trim() || ""
  if (!q) { showToast("Enter a building name.", "error"); return }
  const match = findBuilding(q)
  if (!match) { showToast(`"${q}" not found. Try: Admin Block, IT Block, Library…`, "error"); return }
  navigate(match)
}

// ─── Swap directions ──────────────────────────────────────────────────────────
function swapDirections() {
  const a = document.getElementById("dirFrom")
  const b = document.getElementById("dirTo")
  if (!a || !b) return
  const tmp = a.value; a.value = b.value; b.value = tmp
}

// ─── Turn-by-turn directions ──────────────────────────────────────────────────
const ROUTES = {
  "Main Gate→Admin Block":    ["Exit main gate security cabin","Walk straight along the main road (~80 m)","Turn right at the first junction","Admin Block is the large building on your left (~40 m more)"],
  "Main Gate→IT Block":       ["Exit main gate, head right along the perimeter road","Walk past Admin Block (~120 m)","Take the second left at the IT Block signboard","Enter through the glass-door entrance on ground floor"],
  "Main Gate→Library":        ["Walk straight from main gate (~200 m) along central pathway","Pass Admin Block on your right","Continue past the lawn area","Library is the tall building with the blue signboard"],
  "Main Gate→Canteen":        ["Exit main gate, walk straight (~100 m)","Turn left at the canteen signboard","Canteen is the open-hall building with the yellow facade"],
  "Main Gate→CSE Department": ["Walk straight from main gate (~200 m)","Turn left after Admin Block","CSE Department is in the second building on your right"],
  "Main Gate→Auditorium":     ["Walk straight from main gate (~250 m) along the central road","The Auditorium is the large dome-shaped building straight ahead"],
  "Main Gate→Sports Complex": ["Exit main gate, take the left perimeter road","Walk ~500 m along the boundary road","Sports Complex is at the far end with visible courts"],
  "Main Gate→Medical Center": ["From main gate, take the first right","Medical Center is the building with the red cross sign (~180 m)"],
  "Admin Block→Library":      ["Exit Admin Block main door, turn left","Walk along the central pathway (~80 m)","Library entrance is on your right"],
  "Admin Block→Canteen":      ["Exit Admin Block, turn right","Walk ~80 m along the road","Canteen is straight ahead"],
  "Admin Block→IT Block":     ["Exit Admin Block, walk straight (~130 m)","IT Block is next building on your right"],
  "IT Block→Library":         ["Exit IT Block ground floor","Turn left and walk ~150 m along the covered corridor","Library is at the end of the corridor"],
  "IT Block→Canteen":         ["Exit IT Block, walk south (~100 m)","Canteen is on your left past the parking area"],
  "Library→Canteen":          ["Exit Library front entrance","Turn right and walk ~90 m","Canteen is the open building on your left"],
  "CSE Department→IT Block":  ["Exit CSE main door, turn left","Walk ~120 m along the connecting corridor","IT Block entrance is on your right"],
  "Auditorium→Canteen":       ["Exit Auditorium rear entrance","Walk ~120 m south toward the food court","Canteen is the building with outdoor seating"],
}

function getDirections() {
  const from  = document.getElementById("dirFrom")?.value || "Main Gate"
  const to    = document.getElementById("dirTo")?.value   || "Admin Block"
  const panel = document.getElementById("directionsPanel")
  const steps = document.getElementById("directionSteps")
  const title = document.getElementById("dirTitle")
  if (!steps) return

  if (from === to) {
    steps.innerHTML = `<li><span class="dir-step-num">✓</span><span>You are already at <b>${to}</b>.</span></li>`
    if (panel) panel.style.display = "block"
    return
  }

  const key     = `${from}→${to}`
  const revKey  = `${to}→${from}`
  let route     = ROUTES[key] || (ROUTES[revKey] ? [...ROUTES[revKey]].reverse() : null)
  if (!route) {
    route = [`Start at ${from}`, `Head toward the central campus pathway`, `Follow directional signs for ${to}`, `Arrive at ${to}`]
  }

  if (title) title.textContent = `${from} → ${to}`
  steps.innerHTML = route.map((s,i) => `
    <li>
      <span class="dir-step-num">${i+1}</span>
      <span>${escapeHtml(s)}</span>
    </li>`).join("")

  if (panel) panel.style.display = "block"
  navigate(to)
  showToast(`Directions: ${from} → ${to}`)
}

// ─── Capacity bar ──────────────────────────────────────────────────────────
async function updateCapacityBar() {
  const block = document.getElementById("visitorBlock")?.value
  if (!block) return
  try {
    const res  = await fetch(`${API_BASE}/api/capacity/${encodeURIComponent(block)}`)
    const data = await res.json()
    const pct  = Math.min(Math.round((data.current / data.limit) * 100), 100)
    const fill = document.getElementById("capFill")
    const lbl  = document.getElementById("capLabelText")
    const pctEl= document.getElementById("capPctText")
    if (fill) {
      fill.style.width = pct + "%"
      fill.className = "cap-bar-fill " + (pct >= 100 ? "cap-danger" : pct >= 80 ? "cap-warn" : "cap-ok")
    }
    if (lbl)  lbl.textContent  = `${block}: ${data.current}/${data.limit} visitors`
    if (pctEl) pctEl.textContent = pct + "%"
    const btn = document.getElementById("checkinBtn")
    if (data.full && btn) {
      btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-ban"></i> <span>Block Full</span>'
    } else if (btn) {
      btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> <span>Check In</span>'
    }
  } catch(e) {}
}

// ─── Register visitor ─────────────────────────────────────────────────────────
async function registerVisitor() {
  const name  = document.getElementById("visitorName")?.value?.trim()  || ""
  const phone = document.getElementById("visitorPhone")?.value?.trim() || ""
  const block = document.getElementById("visitorBlock")?.value         || "Main Gate"
  if (!name || !phone) { showToast("Please enter name and phone.", "error"); return }

  const btn = document.getElementById("checkinBtn")
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Checking in…</span>' }

  try {
    const res  = await fetch(API_BASE + "/api/visitors", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ name, phone, block })
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || "Check-in failed")

    // Check frequent visitor
    if (data.isFrequent) {
      const badge = document.getElementById("freqBadge")
      const sub   = document.getElementById("freqSub")
      if (badge) badge.classList.add("show")
      if (sub)   sub.textContent = "Welcome back, frequent visitor!"
      setTimeout(() => badge?.classList.remove("show"), 4000)
    }

    document.getElementById("visitorName").value  = ""
    document.getElementById("visitorPhone").value = ""
    showToast(`✅ ${name} checked in! Pass: ${data.passCode}`)
    loadVisitors(); loadDashboard(); refreshBlockCounts()

    // Navigate to their destination
    if (BUILDINGS[block]) navigate(block)

  } catch(err) {
    showToast("Check-in failed: " + err.message, "error")
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> <span>Check In</span>' }
  }
}

// ─── Load visitors ────────────────────────────────────────────────────────────
async function loadVisitors() {
  try {
    const token = localStorage.getItem("adminToken") || ""
    const res   = await fetch(API_BASE + "/api/visitors", { headers:{ "x-admin-token": token } })
    if (!res.ok) {
      const tbody = document.getElementById("visitorList")
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="empty-state-cell" style="color:#94a3b8;font-size:12px;">
        Admin login required to view visitor list. <a href="login.html" style="color:#2563eb;">Login →</a>
      </td></tr>`
      return
    }
    const visitors = await res.json()
    const tbody = document.getElementById("visitorList")
    if (tbody) {
      tbody.innerHTML = visitors.length
        ? visitors.map(v => `
          <tr>
            <td>${escapeHtml(v.name)} ${v.is_frequent ? "<span title='Frequent visitor'>⭐</span>" : ""}</td>
            <td>${escapeHtml(v.phone)}</td>
            <td>${escapeHtml(v.block)}</td>
            <td>${formatDateTime(v.arrival_time)}</td>
            <td>${formatDateTime(v.exit_time)}</td>
            <td>${!v.exit_time
              ? `<button class="table-btn" onclick="exitVisitor(${v.id})">Exit</button>`
              : `<span style="color:#94a3b8;font-size:11px;">Exited</span>`}</td>
          </tr>`).join("")
        : `<tr><td colspan="6" class="empty-state-cell">No visitors yet.</td></tr>`
    }
    const badge = document.getElementById("visitorCountBadge")
    if (badge) badge.textContent = visitors.filter(v => !v.exit_time).length + " active"
  } catch(e) { console.error("loadVisitors:", e) }
}

async function exitVisitor(id) {
  const token = localStorage.getItem("adminToken")
  if (!token) { showToast("Admin login required to mark exits.", "error"); return }
  try {
    const res = await fetch(`${API_BASE}/api/visitors/${id}/exit`, { method:"PATCH", headers:getAuthHeaders() })
    if (res.status === 401) { showToast("Admin login required.", "error"); return }
    if (!res.ok) throw new Error("Exit failed")
    showToast("Visitor marked as exited.")
    loadVisitors(); loadDashboard(); refreshBlockCounts()
  } catch(e) { showToast("Exit failed: " + e.message, "error") }
}

// ─── Dashboard ─────────────────────────────────────────────────────────────────
async function loadDashboard() {
  try {
    const res  = await fetch(API_BASE + "/api/visitors/dashboard")
    if (!res.ok) return
    const data = await res.json()
    const set  = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val ?? "—" }
    set("totalVisitors",         data.totalVisitors)
    set("insideVisitors",        data.insideVisitors)
    set("popularBlockDashboard", data.popularBlock)
    set("statTotal",             data.totalVisitors)
    set("statInside",            data.insideVisitors)
    set("statExited",            data.exitedToday)
    set("statPopular",           data.popularBlock)
    set("statFrequent",          data.frequentVisitors)
    if (data.avgRating) set("statAvgRating", data.avgRating + " ⭐")
  } catch(e) { console.error("loadDashboard:", e) }
}

// ─── Filter visitors ──────────────────────────────────────────────────────────
function filterVisitors() {
  const val = document.getElementById("visitorFilter")?.value || "all"
  document.querySelectorAll("#visitorList tr").forEach(row => {
    const cell = row.children[2]
    if (!cell) return
    row.style.display = (val === "all" || cell.textContent.trim() === val) ? "" : "none"
  })
}

// ─── Announcements ─────────────────────────────────────────────────────────────
async function loadAnnouncements() {
  const container = document.getElementById("announcementsContainer")
  const countEl   = document.getElementById("annCount")
  if (!container) return
  try {
    const res  = await fetch(API_BASE + "/api/announcements")
    const list = await res.json()
    if (countEl) countEl.textContent = list.length + " notice" + (list.length !== 1 ? "s" : "")
    const icons  = { event:"📅", alert:"⚠️", info:"ℹ️" }
    const colors = { event:"ann-event", alert:"ann-alert", info:"ann-info" }
    container.innerHTML = list.length
      ? list.map(a => `
          <div class="announcement-item ${colors[a.type]||''}">
            <div class="ann-icon">${icons[a.type]||"📌"}</div>
            <div class="ann-body">
              <div class="ann-title">${escapeHtml(a.title)} ${a.pinned ? '<span class="ann-pin">📌 Pinned</span>' : ""}</div>
              <div class="ann-text">${escapeHtml(a.body)}</div>
              <div class="ann-time">${new Date(a.ts).toLocaleDateString([],{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</div>
            </div>
          </div>`).join("")
      : `<p class="empty-state-cell">No announcements.</p>`
  } catch(e) { if (container) container.innerHTML = `<p class="empty-state-cell">Could not load announcements.</p>` }
}

// ─── QR Code generator ────────────────────────────────────────────────────────
function generateBlockQRCodes() {
  const container = document.getElementById("blockQRContainer")
  if (!container) return
  if (typeof QRCode === "undefined") {
    setTimeout(generateBlockQRCodes, 500); return
  }
  const blocks  = Object.keys(BUILDINGS).filter(b => b !== "Main Gate")
  const baseUrl = window.location.origin + (window.location.pathname.replace(/[^/]*$/, "")) + "checkin.html"
  container.innerHTML = ""
  blocks.forEach(block => {
    const url      = `${baseUrl}?block=${encodeURIComponent(block)}`
    const canvasId = `qr-${block.replace(/\s+/g,"-")}`
    const wrapper  = document.createElement("div")
    wrapper.className = "qr-block-card"
    wrapper.innerHTML = `
      <div class="qr-block-icon">${BUILDINGS[block]?.icon||"🏛️"}</div>
      <div class="qr-block-name">${block}</div>
      <canvas id="${canvasId}"></canvas>
      <button class="qr-download-btn" onclick="downloadQR('${block}')">⬇ Download</button>`
    container.appendChild(wrapper)
    QRCode.toCanvas(document.getElementById(canvasId), url,
      { width:128, margin:1, color:{ dark:"#0f172a", light:"#ffffff" } }, () => {})
  })
}

function downloadQR(block) {
  const canvas = document.getElementById(`qr-${block.replace(/\s+/g,"-")}`)
  if (!canvas) return
  const a = document.createElement("a")
  a.href = canvas.toDataURL("image/png")
  a.download = `QR_${block.replace(/\s+/g,"_")}.png`
  a.click()
}

// ─── SOS ─────────────────────────────────────────────────────────────────────
function alertSOS() {
  const overlay = document.getElementById("sosOverlay")
  if (overlay) overlay.style.display = "flex"
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(pos => {
      const lat = pos.coords.latitude.toFixed(6)
      const lng = pos.coords.longitude.toFixed(6)
      const locEl = document.getElementById("sosLocation")
      if (locEl) {
        locEl.textContent = `GPS: ${lat}, ${lng}`
        locEl.href = `https://maps.google.com/?q=${lat},${lng}`
      }
    }, () => {
      const locEl = document.getElementById("sosLocation")
      if (locEl) locEl.textContent = "Location unavailable — call security directly"
    })
  }
}
function closeSOS() {
  const overlay = document.getElementById("sosOverlay")
  if (overlay) overlay.style.display = "none"
}

// ─── QR Scanner ───────────────────────────────────────────────────────────────
let _scanner = null, _scannerRunning = false
function toggleScanner() {
  const overlay = document.getElementById("scannerOverlay")
  const box     = document.getElementById("reader")
  if (!overlay || !box) return
  const isOpen  = overlay.style.display === "flex"
  if (isOpen) {
    overlay.style.display = "none"
    if (_scanner && _scannerRunning) { _scanner.stop().catch(()=>{}); _scannerRunning = false }
    return
  }
  overlay.style.display = "flex"
  box.innerHTML = ""
  if (typeof Html5Qrcode === "undefined") {
    box.innerHTML = `<div style="padding:30px;text-align:center;color:#ef4444;font-size:13px;">Scanner library not loaded.</div>`
    return
  }
  try {
    _scanner = new Html5Qrcode("reader")
    _scanner.start({ facingMode:"environment" }, { fps:10, qrbox:{width:220,height:220} },
      decoded => {
        _scannerRunning = false; _scanner.stop().catch(()=>{})
        overlay.style.display = "none"
        if (decoded.startsWith("http")) window.location.href = decoded
        else showToast("QR: " + decoded)
      }, () => {}
    ).then(() => { _scannerRunning = true }).catch(err => {
      box.innerHTML = `<div style="padding:24px;text-align:center;color:#ef4444;font-size:13px;">Camera access denied.<br><small>${err}</small></div>`
    })
  } catch(e) {
    box.innerHTML = `<div style="padding:24px;text-align:center;color:#ef4444;font-size:13px;">Scanner error: ${e.message}</div>`
  }
}
document.addEventListener("click", e => {
  const overlay = document.getElementById("scannerOverlay")
  if (overlay && e.target === overlay) toggleScanner()
})

// ─── Misc ─────────────────────────────────────────────────────────────────────
function sharePage() {
  const data = { title:"CampusNav · Sathyabama IST", url: window.location.href }
  if (navigator.share) navigator.share(data)
  else { navigator.clipboard.writeText(data.url); showToast("Link copied!") }
}
function callHelp() { window.location.href = "tel:04424503150" }

// ─── CSV download ──────────────────────────────────────────────────────────────
async function downloadCSV() {
  try {
    const res = await fetch(API_BASE + "/api/visitors", { headers:getAuthHeaders() })
    if (res.status === 401) { showToast("Admin login required.", "error"); return }
    const data = await res.json()
    let csv = "ID,Name,Phone,Block,Arrival,Exit,Pass Code\n"
    data.forEach(v => { csv += `${v.id},"${v.name}","${v.phone}","${v.block}","${formatDateTime(v.arrival_time)}","${formatDateTime(v.exit_time)}","${v.pass_code||""}"\n` })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv],{type:"text/csv"}))
    a.download = "campus_visitors.csv"; a.click()
    URL.revokeObjectURL(a.href)
  } catch(e) { showToast("CSV failed: " + e.message, "error") }
}

// ─── Theme button init ────────────────────────────────────────────────────────
const themeBtn = document.getElementById("themeToggleBtn")
if (themeBtn) {
  const t = localStorage.getItem("theme") || "light"
  themeBtn.innerHTML = t === "dark" ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>'
}

// ─── Year ──────────────────────────────────────────────────────────────────────
const yearSpan = document.getElementById("yearSpan")
if (yearSpan) yearSpan.textContent = new Date().getFullYear()

// ─── URL param: start location ─────────────────────────────────────────────────
const _params      = new URLSearchParams(window.location.search)
const _startLoc    = _params.get("start")
if (_startLoc) localStorage.setItem("start", _startLoc)

// ─── Boot ─────────────────────────────────────────────────────────────────────
window.addEventListener("load", () => {
  checkBackendHealth()
  initMap()
  loadVisitors()
  loadDashboard()
  loadAnnouncements()
  generateBlockQRCodes()
  updateCapacityBar()
  setInterval(() => { loadVisitors(); loadDashboard(); checkBackendHealth() }, 15000)
  setInterval(refreshBlockCounts, 30000)
})

// Expose all to global scope (used by inline onclick in HTML)
Object.assign(window, {
  toggleTheme, navigate, searchBuilding, registerVisitor, loadVisitors,
  loadDashboard, exitVisitor, filterVisitors, downloadCSV, downloadQR,
  toggleScanner, alertSOS, closeSOS, sharePage, callHelp, locateMe,
  getDirections, swapDirections, clearRoute, updateCapacityBar,
  generateBlockQRCodes, openGoogleMaps, refreshBlockCounts
})
