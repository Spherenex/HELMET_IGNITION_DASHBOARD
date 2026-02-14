// App.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ref, onValue, query, limitToLast, set } from "firebase/database";
import { db, NODE } from "./firebase";

import CameraControls from "./components/CameraControls";
import NotificationSystem from "./components/NotificationSystem";
import { ErrorBoundary, StatusIndicator } from "./components/UIHelpers";
import { BACKEND_BASE, buildBackendUrl, cacheBust } from "./utils/backend";

import {
  Shield,
  Camera,
  MapPin,
  Activity,
  AlertTriangle,
  Battery,
  BarChart3,
  Navigation,
  Clock,
  AlertCircle,
  Zap,
  Phone,
} from "lucide-react";

import Chart from "chart.js/auto";

const BACKEND = BACKEND_BASE;

/** Build snapshot URL with proper backend base and cache-bust */
function getSnapshotUrl(snapshot) {
  if (!snapshot) {
    console.warn("[SNAPSHOT URL] No snapshot object provided");
    return "";
  }
  
  // Try to get URL from various fields
  const rawUrl = snapshot.url || snapshot.path || snapshot.imageUrl || snapshot.file || "";
  if (!rawUrl) {
    console.warn("[SNAPSHOT URL] No URL field found in snapshot:", snapshot);
    return "";
  }
  
  const u0 = String(rawUrl).trim();
  
  // If already absolute URL, use it directly
  if (/^https?:\/\//i.test(u0)) {
    const finalUrl = cacheBust(u0);
    return finalUrl;
  }
  
  // If it's just a filename (no slashes), prepend /snapshots/
  const isFilenameOnly = !u0.includes("/") && !u0.includes("\\");
  const path = isFilenameOnly ? `/snapshots/${u0}` : u0;
  
  // Build full URL with backend base
  const finalUrl = cacheBust(buildBackendUrl(path));
  return finalUrl;
}

function StatusBadge({ type, children }) {
  return <span className={`status-badge ${type}`}>{children}</span>;
}

function Card({ children, style }) {
  return (
    <div className="card card-hover" style={style}>
      {children}
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, status }) {
  return (
    <div className="metric-card">
      <div className="metric-content">
        <div className={`metric-icon ${status}`}>
          <Icon size={24} />
        </div>
        <div className="metric-text">
          <p>{label}</p>
          <p>{value}</p>
        </div>
      </div>
    </div>
  );
}

/** Fallback SVG for broken images */
function brokenSvgDataUri(text = "Snapshot not loading") {
  return (
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'>
        <rect width='100%' height='100%' fill='#111827'/>
        <text x='50%' y='50%' fill='#93c5fd' font-size='18' text-anchor='middle' dominant-baseline='middle'>
          ${text}
        </text>
      </svg>`
    )
  );
}

/** Camera alert banner (inside camera card) */
function CameraAlertBanner({ rtdb }) {
  const helmet = Number(rtdb.Helmet || 0);
  const mobile = Number(rtdb.Mobile || 0);
  const baby = Number(rtdb.BabyTank || 0);
  const alcohol = Number(rtdb.Alcohol || 0);
  const accident = Number(rtdb.MPU || 0);
  const relay = Number(rtdb.Relay || 0);

  const alerts = [];
  if (alcohol === 1) alerts.push({ type: "danger", msg: "Alcohol detected. Ignition blocked." });
  if (accident === 1) alerts.push({ type: "danger", msg: `Accident detected (${rtdb.MPU_Event || "MPU"}).` });
  if (helmet === 1) alerts.push({ type: "warning", msg: "Helmet NOT detected. Ignition blocked." });
  if (mobile === 1) alerts.push({ type: "warning", msg: "Mobile phone detected while riding." });
  if (baby === 1) alerts.push({ type: "warning", msg: "Unusual passenger / baby tank detected." });

  if (!alerts.length) {
    return (
      <div
        style={{
          margin: "10px 0 14px",
          padding: "8px 10px",
          borderRadius: 10,
          background: "rgba(16,185,129,0.12)",
          border: "1px solid rgba(16,185,129,0.25)",
          color: "#6ee7b7",
          fontSize: 12,
          display: "flex",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <Shield size={14} />
        <span style={{ flex: "1 1 auto", minWidth: 0 }}>Camera status OK. No violations.</span>
        <span style={{ opacity: 0.85, flexShrink: 0, fontSize: 11 }}>
          Ignition: {relay === 1 ? "ON" : "OFF"}
        </span>
      </div>
    );
  }

  // show all alerts in one line (not only helmet)
  const dangerMsgs = alerts.filter((a) => a.type === "danger").map((a) => a.msg);
  const warnMsgs = alerts.filter((a) => a.type === "warning").map((a) => a.msg);
  const msg = [...dangerMsgs, ...warnMsgs].join(" | ");

  const topType = dangerMsgs.length ? "danger" : "warning";
  const bg = topType === "danger" ? "rgba(239,68,68,0.14)" : "rgba(245,158,11,0.14)";
  const br = topType === "danger" ? "rgba(239,68,68,0.30)" : "rgba(245,158,11,0.30)";
  const tx = topType === "danger" ? "#fca5a5" : "#fcd34d";

  return (
    <div
      style={{
        margin: "8px 0 10px",
        padding: "8px 10px",
        borderRadius: 10,
        background: bg,
        border: `1px solid ${br}`,
        color: tx,
        fontSize: 12,
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        flexWrap: "wrap",
      }}
    >
      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: "1 1 0%", minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 12 }}>ALERT</div>
        <div style={{ wordBreak: "break-word", lineHeight: 1.4 }}>{msg}</div>
      </div>

      <div style={{ opacity: 0.9, fontSize: 11, flexShrink: 0, whiteSpace: "nowrap" }}>
        Ignition: {relay === 1 ? "ON" : "OFF"}
      </div>
    </div>
  );
}

export default function App() {
  const [rtdb, setRtdb] = useState({});
  const [logs, setLogs] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [status, setStatus] = useState(null);
  const [currentGPS, setCurrentGPS] = useState({ lat: 0, lon: 0 });

  const chartRef = useRef(null);
  const chartObj = useRef(null);

  // ---------- RTDB main node ----------
  useEffect(() => {
    const unsub = onValue(ref(db, NODE), (snap) => setRtdb(snap.val() || {}));
    return () => unsub();
  }, []);

  // ---------- Logs ----------
  useEffect(() => {
    const qLogs = query(ref(db, `${NODE}/logs`), limitToLast(60));
    const unsub = onValue(qLogs, (snap) => {
      const v = snap.val() || {};
      const arr = Object.entries(v).map(([id, x]) => ({ id, ...x }));
      arr.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      setLogs(arr);
    });
    return () => unsub();
  }, []);

  // ---------- Snapshots ----------
  useEffect(() => {
    const qSnaps = query(ref(db, `${NODE}/snapshots`), limitToLast(60));
    const unsub = onValue(qSnaps, (snap) => {
      const v = snap.val() || {};
      const arr = Object.entries(v).map(([id, x]) => ({ id, ...x }));
      arr.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      
      // Filter out snapshots without valid URLs
      const validSnapshots = arr.filter(s => {
        const hasUrl = s.url || s.path || s.imageUrl || s.file;
        if (!hasUrl) {
          console.warn(`[SNAPSHOTS] Skipping snapshot without URL:`, s);
          return false;
        }
        return true;
      });
      
      console.log(`[SNAPSHOTS] Loaded ${validSnapshots.length}/${arr.length} valid snapshots from Firebase`);
      setSnapshots(validSnapshots);
    });
    return () => unsub();
  }, []);

  // ---------- Backend status ping ----------
  useEffect(() => {
    if (!BACKEND) return;
    let t = null;
    const run = async () => {
      try {
        const res = await fetch(`${BACKEND}/api/status`);
        const js = await res.json();
        setStatus(js);
      } catch {
        setStatus(null);
      }
      t = setTimeout(run, 1000);
    };
    run();
    return () => t && clearTimeout(t);
  }, []);

  // ---------- Browser GPS → also push to Firebase for Telegram alerts ----------
  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setCurrentGPS({ lat, lon });
        // Write GPS to Firebase so backend/Telegram can read it
        set(ref(db, `${NODE}/GPS`), { lat, lon }).catch(() => {});
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // ---------- Chart ----------
  useEffect(() => {
    if (!chartRef.current) return;

    const ax = Number(rtdb.MPU_Ax || 0);
    const ay = Number(rtdb.MPU_Ay || 0);
    const az = Number(rtdb.MPU_Az || 0);
    const gf = Number(rtdb.MPU_GForce || 0);

    if (!chartObj.current) {
      const ctx = chartRef.current.getContext("2d");
      chartObj.current = new Chart(ctx, {
        type: "line",
        data: {
          labels: [],
          datasets: [
            { label: "Ax", data: [], borderColor: "#ef4444", tension: 0.4, pointRadius: 1 },
            { label: "Ay", data: [], borderColor: "#3b82f6", tension: 0.4, pointRadius: 1 },
            { label: "Az", data: [], borderColor: "#10b981", tension: 0.4, pointRadius: 1 },
            { label: "GForce", data: [], borderColor: "#f59e0b", tension: 0.4, pointRadius: 1 },
          ],
        },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 0 } },
      });
    }

    const c = chartObj.current;
    const label = new Date().toLocaleTimeString();

    c.data.labels.push(label);
    c.data.datasets[0].data.push(ax);
    c.data.datasets[1].data.push(ay);
    c.data.datasets[2].data.push(az);
    c.data.datasets[3].data.push(gf);

    if (c.data.labels.length > 30) {
      c.data.labels.shift();
      c.data.datasets.forEach((d) => d.data.shift());
    }
    c.update("none");
  }, [rtdb.MPU_Ax, rtdb.MPU_Ay, rtdb.MPU_Az, rtdb.MPU_GForce]);

  // ---------- Derived values ----------
  const relay = Number(rtdb.Relay || 0);
  const ignition = rtdb.IgnitionStatus || (relay ? "ON" : "OFF");

  const gps = useMemo(() => {
    if (currentGPS.lat && currentGPS.lon) return currentGPS;
    const g = rtdb.GPS || {};
    return { lat: Number(g.lat || 0), lon: Number(g.lon || 0) };
  }, [rtdb, currentGPS]);

  return (
    <div className="container">
      <NotificationSystem rtdb={rtdb} />

      <header className="header">
        <div className="header-content">
          <div className="header-row">
            <div className="logo-section">
              <div className="logo-icon">
                <Shield size={24} />
              </div>
              <div className="logo-text">
                <h1>Safety Dashboard</h1>
                <p>Node: /{NODE}</p>
              </div>
            </div>

            <div className="header-right">
              <div className="status-badges desktop-only">
                <StatusBadge type={relay === 0 ? "danger" : "success"}>
                  <Zap size={12} style={{ marginRight: 4 }} />
                  Ignition: {ignition}
                </StatusBadge>

                <StatusBadge type={Number(rtdb.Helmet || 0) === 1 ? "danger" : "success"}>
                  <Shield size={12} style={{ marginRight: 4 }} />
                  Helmet: {Number(rtdb.Helmet || 0) === 1 ? "VIOLATION" : "OK"}
                </StatusBadge>

                <StatusBadge type={Number(rtdb.Alcohol || 0) === 1 ? "danger" : "success"}>
                  <AlertTriangle size={12} style={{ marginRight: 4 }} />
                  Alcohol: {Number(rtdb.Alcohol || 0)}
                </StatusBadge>

                <StatusBadge type={Number(rtdb.MPU || 0) === 1 ? "danger" : "success"}>
                  <Activity size={12} style={{ marginRight: 4 }} />
                  Accident: {Number(rtdb.MPU || 0)}
                </StatusBadge>
              </div>

              <StatusIndicator status={status} />
            </div>
          </div>

          <div className="mobile-only" style={{ paddingBottom: "1rem" }}>
            <div className="status-badges">
              <StatusBadge type={relay === 0 ? "danger" : "success"}>Ignition: {ignition}</StatusBadge>

              <StatusBadge type={Number(rtdb.Helmet || 0) === 1 ? "danger" : "success"}>
                Helmet: {Number(rtdb.Helmet || 0) === 1 ? "VIOLATION" : "OK"}
              </StatusBadge>

              <StatusBadge type={Number(rtdb.Alcohol || 0) === 1 ? "danger" : "success"}>
                Alcohol: {Number(rtdb.Alcohol || 0)}
              </StatusBadge>

              <StatusBadge type={Number(rtdb.MPU || 0) === 1 ? "danger" : "success"}>
                Accident: {Number(rtdb.MPU || 0)}
              </StatusBadge>
            </div>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="metrics-grid">
          <MetricCard
            icon={Phone}
            label="Mobile Detection"
            value={Number(rtdb.Mobile || 0) === 1 ? "Detected" : "Clear"}
            status={Number(rtdb.Mobile || 0) === 1 ? "warning" : "success"}
          />
          <MetricCard
            icon={Battery}
            label="Baby Tank"
            value={Number(rtdb.BabyTank || 0) === 1 ? "Detected" : "Clear"}
            status={Number(rtdb.BabyTank || 0) === 1 ? "warning" : "success"}
          />
          <MetricCard
            icon={AlertCircle}
            label="Alcohol ADC"
            value={Number(rtdb.Alcohol_ADC || 0)}
            status={Number(rtdb.Alcohol_ADC || 0) > 500 ? "warning" : "success"}
          />
          <MetricCard
            icon={Activity}
            label="MPU Event"
            value={rtdb.MPU_Event || "None"}
            status={rtdb.MPU_Event && rtdb.MPU_Event !== "None" ? "warning" : "success"}
          />
        </div>

        <div className="dashboard-grid">
          <div className="left-column">
            <Card>
              <h3 className="card-title">
                <Camera size={20} />
                USB Camera Controls
              </h3>

              <CameraAlertBanner rtdb={rtdb} />

              <ErrorBoundary>
                <CameraControls />
              </ErrorBoundary>
            </Card>

            <Card>
              <h3 className="card-title">
                <BarChart3 size={20} />
                MPU / GForce Monitoring
              </h3>
              <div className="chart-container">
                <ErrorBoundary>
                  <canvas ref={chartRef} style={{ width: "100%", height: "220px" }} />
                </ErrorBoundary>
              </div>
            </Card>
          </div>

          <div className="right-column">
            <Card>
              <h3 className="card-title">
                <MapPin size={20} />
                GPS Location
              </h3>
              <p className="muted" style={{ marginBottom: "1rem" }}>
                Lat: {gps.lat.toFixed(6)} | Lon: {gps.lon.toFixed(6)}
              </p>

              <div className="map-container map-gradient">
                {gps.lat && gps.lon ? (
                  <div className="map-inner">
                    <MapPin size={48} style={{ opacity: 0.9 }} />
                    <div style={{ fontSize: "1.1rem", fontWeight: 600, marginTop: 10, marginBottom: 4 }}>Location Tracked</div>
                    <div style={{ fontSize: "0.8rem", opacity: 0.9, marginBottom: 12 }}>
                      {gps.lat.toFixed(4)}, {gps.lon.toFixed(4)}
                    </div>
                    <a
                      href={`https://www.google.com/maps?q=${gps.lat},${gps.lon}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "white", textDecoration: "underline", fontSize: "0.8rem" }}
                    >
                      View on Google Maps →
                    </a>
                  </div>
                ) : (
                  <div className="map-inner">
                    <Navigation size={36} style={{ opacity: 0.7 }} />
                    <p style={{ fontSize: "0.8rem", margin: "8px 0", fontWeight: 500 }}>GPS Searching...</p>
                    <p style={{ fontSize: "0.7rem", opacity: 0.8, margin: 0 }}>Waiting for location signal</p>
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <h3 className="card-title">
                <Clock size={20} />
                Recent Activity
              </h3>
              <div className="logs-container scrollbar-thin">
                {logs.length ? (
                  logs.slice(0, 8).map((log, idx) => (
                    <div key={log.id || idx} className="log-item">
                      <div style={{ marginTop: 2 }}>
                        <AlertCircle size={14} style={{ color: "#60a5fa" }} />
                      </div>
                      <div className="log-content">
                        <div className="log-header">
                          <p className="log-time">{log.time || "--:--"}</p>
                          <StatusBadge type="info">{log.type || "INFO"}</StatusBadge>
                        </div>
                        <p className="log-message">{log.message || "No message"}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty-state" style={{ padding: "2rem 0" }}>
                    <Clock size={32} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
                    <p>No recent activity</p>
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <h3 className="card-title">
                <Camera size={20} />
                Snapshots
              </h3>

              <div className="gallery-grid">
                {snapshots.length ? (
                  snapshots.slice(0, 6).map((s, idx) => {
                    const key = s.id || s.key || `${idx}`;
                    const imgUrl = getSnapshotUrl(s);
                    const label = s.label || s.time || "snapshot";

                    return (
                      <a
                        key={key}
                        href={imgUrl || "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="gallery-item"
                        title={`${label} - ${imgUrl || "No URL"}`}
                        onClick={(e) => {
                          if (!imgUrl) {
                            e.preventDefault();
                            console.error("[SNAPSHOT] No URL for snapshot:", s);
                          }
                        }}
                      >
                        <img
                          src={imgUrl || brokenSvgDataUri("No URL in Firebase")}
                          alt={label}
                          loading="lazy"
                          onLoad={(e) => {
                            // Only log successful loads occasionally to reduce console spam
                            if (Math.random() < 0.1) {
                              console.log("[SNAPSHOT] Loaded successfully:", imgUrl);
                            }
                            e.currentTarget.style.opacity = '1';
                          }}
                          onError={(e) => {
                            console.error("[SNAPSHOT] Load failed:", imgUrl);
                            e.currentTarget.src = brokenSvgDataUri(`Failed to load\n${s.file || s.label || 'snapshot'}`);
                            e.currentTarget.style.opacity = '0.6';
                          }}
                          style={{ 
                            opacity: '0.9',
                            transition: 'opacity 0.2s ease'
                          }}
                        />
                        <div
                          style={{
                            position: "absolute",
                            bottom: 0,
                            left: 0,
                            right: 0,
                            padding: "0.5rem",
                            background: "rgba(0,0,0,0.75)",
                            color: "white",
                            fontSize: "0.7rem",
                            textAlign: "center",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap"
                          }}
                        >
                          {label}
                        </div>
                      </a>
                    );
                  })
                ) : (
                  <div className="empty-state" style={{ gridColumn: "1 / -1", padding: "2rem 0" }}>
                    <Camera size={32} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
                    <p>No snapshots available</p>
                  </div>
                )}
              </div>

              <p className="muted" style={{ marginTop: 10, fontSize: 12, opacity: 0.8 }}>
                Backend should serve: <b>{BACKEND ? `${BACKEND}/snapshots/&lt;file&gt;` : "Configure backend URL or run API on port 5000"}</b>
              </p>
            </Card>
          </div>
        </div>

        <Card style={{ marginTop: "2rem" }}>
          <details>
            <summary className="raw-summary">
              <BarChart3 size={20} style={{ marginRight: 8 }} />
              Raw Firebase Data
              <span className="raw-arrow">▼</span>
            </summary>
            <div className="raw-box scrollbar-thin">
              <pre className="raw-pre">{JSON.stringify(rtdb, null, 2)}</pre>
            </div>
          </details>
        </Card>
      </main>
    </div>
  );
}
