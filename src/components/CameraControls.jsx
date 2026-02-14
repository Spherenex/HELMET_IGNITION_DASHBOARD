import React, { useEffect, useState, useRef, useMemo } from "react";
import Webcam from "react-webcam";
import { Camera, Video, VideoOff, Download, AlertTriangle, Shield, Smartphone, Baby } from "lucide-react";
import { BACKEND_BASE } from "../utils/backend";

const BACKEND = BACKEND_BASE;

export default function CameraControls() {
  const webcamRef = useRef(null);
  const isProcessingRef = useRef(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState(null);

  const [capturedImages, setCapturedImages] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [annotatedImage, setAnnotatedImage] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    let interval;
    if (isStreaming && cameraReady) {
      interval = setInterval(() => sendFrameForPrediction(), 850);
    }
    return () => interval && clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStreaming, cameraReady]);

  const startCamera = () => {
    setError(null);
    setCameraReady(false);
    setAnnotatedImage(null);
    setPredictions([]);
    if (!BACKEND) setError("Backend URL missing. Set VITE_BACKEND_URL or run API on the default port.");
    setIsStreaming(true);
  };

  const stopCamera = () => {
    const video = webcamRef.current?.video;
    const stream = video?.srcObject;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    setIsStreaming(false);
    setCameraReady(false);
    setAnnotatedImage(null);
    setPredictions([]);
  };

  const sendFrameForPrediction = async () => {
    if (!webcamRef.current || isProcessingRef.current || !BACKEND) return;

    const imageSrc = webcamRef.current.getScreenshot();
    if (!imageSrc || !imageSrc.startsWith("data:image")) return;

    try {
      isProcessingRef.current = true;

      const res = await fetch(`${BACKEND}/api/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: imageSrc }),
      });

      if (!res.ok) return;

      const js = await res.json();

      if (js.annotated_image) setAnnotatedImage(js.annotated_image);

      const item = {
        helmet_violation: Number(js?.predictions?.helmet_violation ?? 0),
        phone_detected: Number(js?.predictions?.phone_detected ?? 0),
        baby_detected: Number(js?.predictions?.baby_detected ?? 0),
        person_count: Number(js?.predictions?.person_count ?? 0),
        confidence: Number(js?.confidence ?? 0),
        ignition: js?.ignition ?? "--",
        relay: Number(js?.relay ?? 0),
        timestamp: new Date().toLocaleTimeString(),
      };

      setPredictions((prev) => [item, ...prev].slice(0, 10));
    } catch (e) {
      // silent
    } finally {
      isProcessingRef.current = false;
    }
  };

  const latest = predictions[0];

  // ---- Alerts: show ALL (helmet + mobile + baby) ----
  const alertText = useMemo(() => {
    if (!latest) return "";
    const a = [];
    if (Number(latest.helmet_violation) === 1) a.push("NO HELMET");
    if (Number(latest.phone_detected) === 1) a.push("MOBILE");
    if (Number(latest.baby_detected) === 1) a.push("BABY/TANK");
    return a.join(" | ");
  }, [latest]);

  // Border colors:
  // - Helmet = orange (NOT red)
  // - Phone/baby = yellow/purple
  // - Red only if you want severe condition (keep OFF here)
  const borderColor = useMemo(() => {
    if (!latest) return "rgba(148,163,184,0.4)";
    if (Number(latest.phone_detected) === 1) return "rgba(245,158,11,0.95)"; // orange
    if (Number(latest.baby_detected) === 1) return "rgba(217,70,239,0.95)"; // purple
    if (Number(latest.helmet_violation) === 1) return "rgba(245,158,11,0.95)"; // orange (no red)
    return "rgba(16,185,129,0.95)"; // green
  }, [latest]);

  // ---- Snapshot capture: use annotated image (with bounding boxes) if available ----
  const captureAndSaveSnapshot = async () => {
    console.log("[SNAPSHOT] Capture initiated");
    
    if (!BACKEND) {
      setError("Backend URL missing. Set VITE_BACKEND_URL in .env or ensure API runs on port 5000.");
      return;
    }
    
    if (!webcamRef.current) {
      setError("Webcam not ready");
      return;
    }

    try {
      // ✅ Use annotated image (with bounding boxes) if available, else raw webcam
      const imageSrc = annotatedImage || webcamRef.current.getScreenshot();
      
      if (!imageSrc || !imageSrc.startsWith("data:image")) {
        setError("Camera image not available. Wait 2 seconds and try again.");
        return;
      }

      const tsLabel = new Date().toLocaleString();

      const label = `H:${Number(latest?.helmet_violation || 0)} M:${Number(
        latest?.phone_detected || 0
      )} B:${Number(latest?.baby_detected || 0)} P:${Number(latest?.person_count || 0)}`;

      const meta = {
        Helmet: Number(latest?.helmet_violation || 0),
        Mobile: Number(latest?.phone_detected || 0),
        BabyTank: Number(latest?.baby_detected || 0),
        persons: Number(latest?.person_count || 0),
        conf: Number(latest?.confidence || 0),
      };

      setIsSaving(true);
      setError(null);

      const res = await fetch(`${BACKEND}/api/save_snapshot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: imageSrc, label, meta }),
      });

      const js = await res.json();

      if (!res.ok || !js?.success) {
        throw new Error(js?.error || `Save snapshot failed (${res.status})`);
      }

      const fullUrl = js.url;
      console.log("[SNAPSHOT] Saved:", fullUrl);
      
      setCapturedImages((prev) =>
        [{ id: Date.now(), src: fullUrl, timestamp: tsLabel, filename: js.filename }, ...prev].slice(0, 6)
      );
      
      setError(null);
    } catch (e) {
      console.error("[SNAPSHOT] ERROR:", e);
      setError(`Snapshot save failed: ${e.message || e}`);
    } finally {
      setIsSaving(false);
    }
  };

  const downloadImage = (imageSrc, timestamp) => {
    const link = document.createElement("a");
    link.download = `snapshot_${timestamp.replace(/[/:]/g, "-")}.jpg`;
    link.href = imageSrc;
    link.click();
  };

  return (
    <div className="cam-root">
      <div className="cam-toolbar">
        <button
          onClick={isStreaming ? stopCamera : startCamera}
          className={`btn ${isStreaming ? "btn-danger" : "btn-success"}`}
        >
          {isStreaming ? <VideoOff size={16} /> : <Video size={16} />}
          <span>{isStreaming ? "Stop Detection" : "Start Detection"}</span>
        </button>

        {isStreaming && (
          <>
            <button
              onClick={captureAndSaveSnapshot}
              className="btn btn-primary"
              disabled={isSaving || !cameraReady}
            >
              <Camera size={16} />
              <span>{isSaving ? "Saving..." : "Capture (Save)"}</span>
            </button>

            <div className={`status-badge ${cameraReady ? "success" : "warning"}`}>
              {!cameraReady ? "Camera Connecting..." : "YOLO Active"}
            </div>
          </>
        )}
      </div>

      {isStreaming && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0.4rem 0.65rem",
            marginBottom: "0.4rem",
            background: "rgba(255,255,255,0.05)",
            borderRadius: "0.5rem",
            fontSize: "0.78rem",
            flexWrap: "wrap",
            gap: "0.25rem",
          }}
        >
          <span style={{ color: !cameraReady ? "#fbbf24" : alertText ? "#fbbf24" : "#34d399", flex: "1 1 auto", minWidth: 0 }}>
            {!cameraReady
              ? "Camera connecting..."
              : alertText
              ? `Violations: ${alertText}`
              : "Camera OK. No violations."}
          </span>
          <span style={{ color: latest?.ignition === "ON" ? "#34d399" : "#f87171", flexShrink: 0 }}>
            Ignition: {latest?.ignition || "--"}
          </span>
        </div>
      )}

      {error && <div className="error-message">{error}</div>}

      <div
        className="video-container"
        style={{
          position: "relative",
          border: `3px solid ${borderColor}`,
          boxShadow: `0 0 0 2px rgba(0,0,0,0.25), 0 0 18px ${borderColor}`,
        }}
      >
        {/* small overlay inside camera - shows all alerts */}
        {isStreaming && latest && alertText && (
          <div
            style={{
              position: "absolute",
              top: 10,
              left: 10,
              zIndex: 5,
              padding: "8px 10px",
              borderRadius: 10,
              display: "flex",
              gap: 8,
              alignItems: "center",
              background: "rgba(0,0,0,0.55)",
              border: `1px solid ${borderColor}`,
              color: "white",
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            <AlertTriangle size={16} />
            <span>{alertText}</span>
          </div>
        )}

        {isStreaming ? (
          <div className="cam-stage" style={{ position: "relative" }}>
            <Webcam
              ref={webcamRef}
              audio={false}
              screenshotFormat="image/jpeg"
              screenshotQuality={0.92}
              videoConstraints={{ width: 640, height: 480 }}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
              onUserMedia={() => setCameraReady(true)}
              onUserMediaError={(err) => {
                setError(`Camera error: ${err.message || err}`);
                setCameraReady(false);
              }}
            />

            {/* overlay annotated image with bounding boxes */}
            {annotatedImage && (
              <img
                src={annotatedImage}
                alt="Detection"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  pointerEvents: "none",
                }}
              />
            )}
          </div>
        ) : (
          <div className="empty-state">
            <div style={{ textAlign: "center" }}>
              <Camera size={48} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
              <p>Click "Start Detection"</p>
              <p className="muted">Uses best.pt + person model</p>
            </div>
          </div>
        )}
      </div>

      {capturedImages.length > 0 && (
        <div>
          <h4 className="section-title">
            <Camera size={16} />
            Captured Images ({capturedImages.length})
          </h4>

          <div className="capture-grid">
            {capturedImages.map((img) => (
              <div key={img.id} className="capture-item">
                <img src={img.src} alt="capture" />
                <button
                  onClick={() => downloadImage(img.src, img.timestamp)}
                  className="capture-download"
                  title="Download"
                >
                  <Download size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* History */}
      {predictions.length > 0 && (
        <div style={{ marginTop: "1.5rem" }}>
          <h4 className="section-title">
            <AlertTriangle size={16} />
            Detection History ({predictions.length})
          </h4>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {predictions.map((pred, idx) => {
              const isLatest = idx === 0;
              const hasHelmetViolation = Number(pred.helmet_violation) === 1;
              const hasPhone = Number(pred.phone_detected) === 1;
              const hasBaby = Number(pred.baby_detected) === 1;

              return (
                <div
                  key={idx}
                  style={{
                    padding: "0.5rem 0.65rem",
                    background: isLatest ? "rgba(59, 130, 246, 0.1)" : "rgba(255,255,255,0.03)",
                    border: `1px solid ${isLatest ? "rgba(59, 130, 246, 0.3)" : "rgba(255,255,255,0.08)"}`,
                    borderRadius: "0.5rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8", flexShrink: 0 }}>
                    {pred.timestamp}
                  </span>

                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", flex: "1 1 0%", minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "3px",
                        padding: "3px 8px",
                        borderRadius: "999px",
                        fontSize: "0.68rem",
                        fontWeight: 600,
                        background: hasHelmetViolation ? "rgba(245, 158, 11, 0.2)" : "rgba(16, 185, 129, 0.2)",
                        color: hasHelmetViolation ? "#fcd34d" : "#6ee7b7",
                        border: `1px solid ${
                          hasHelmetViolation ? "rgba(245, 158, 11, 0.3)" : "rgba(16, 185, 129, 0.3)"
                        }`,
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Shield size={11} />
                      {hasHelmetViolation ? "NO HELMET" : "Helmet OK"}
                    </div>

                    {hasPhone && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "3px",
                          padding: "3px 8px",
                          borderRadius: "999px",
                          fontSize: "0.68rem",
                          fontWeight: 600,
                          background: "rgba(245, 158, 11, 0.2)",
                          color: "#fcd34d",
                          border: "1px solid rgba(245, 158, 11, 0.3)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <Smartphone size={11} />
                        MOBILE
                      </div>
                    )}

                    {hasBaby && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "3px",
                          padding: "3px 8px",
                          borderRadius: "999px",
                          fontSize: "0.68rem",
                          fontWeight: 600,
                          background: "rgba(217, 70, 239, 0.2)",
                          color: "#e9d5ff",
                          border: "1px solid rgba(217, 70, 239, 0.3)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <Baby size={11} />
                        BABY/TANK
                      </div>
                    )}

                    <div
                      style={{
                        padding: "3px 8px",
                        borderRadius: "999px",
                        fontSize: "0.68rem",
                        background: "rgba(148, 163, 184, 0.2)",
                        color: "#cbd5e1",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Persons: {pred.person_count}
                    </div>

                    <div
                      style={{
                        padding: "3px 8px",
                        borderRadius: "999px",
                        fontSize: "0.68rem",
                        background: "rgba(148, 163, 184, 0.15)",
                        color: "#94a3b8",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {(Number(pred.confidence) * 100).toFixed(0)}%
                    </div>
                  </div>

                  {isLatest && (
                    <span
                      style={{
                        padding: "2px 6px",
                        borderRadius: "999px",
                        fontSize: "0.6rem",
                        fontWeight: 700,
                        background: "rgba(59, 130, 246, 0.3)",
                        color: "#93c5fd",
                        flexShrink: 0,
                      }}
                    >
                      LATEST
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
