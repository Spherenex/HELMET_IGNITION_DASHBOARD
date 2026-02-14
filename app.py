# app.py (FIXED SNAPSHOT URL + LOGS + CAMERA ALERT SUPPORT)
import os, time, base64
import numpy as np
import cv2
from datetime import datetime
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv

from detector import VisionDetector
from firebase_admin_init import rtdb_ref
from telegram_notifier import send_accident_alert, start_firebase_mpu_listener

load_dotenv()

APP_DIR = os.path.abspath(os.path.dirname(__file__))

# ✅ Always use ONE snapshots folder
SNAP_DIR = os.path.abspath(os.getenv("SNAP_DIR", os.path.join(APP_DIR, "snapshots")))
os.makedirs(SNAP_DIR, exist_ok=True)

FIREBASE_NODE = os.getenv("FIREBASE_NODE", "YOLO_Hel")
CONF_THRES = float(os.getenv("CONF_THRES", "0.35"))

GFORCE_LOW_THRES = float(os.getenv("GFORCE_LOW_THRES", "0.40"))
GFORCE_HIGH_THRES = float(os.getenv("GFORCE_HIGH_THRES", "2.50"))
AX_LOW = float(os.getenv("AX_LOW", "2000"))
AY_LOW = float(os.getenv("AY_LOW", "2000"))
AZ_LOW = float(os.getenv("AZ_LOW", "2000"))

MODEL_PATH = os.path.join(APP_DIR, "models", "best.pt")

app = Flask(__name__)
CORS(app, resources={
    r"/*": {
        "origins": "*",
        "methods": ["GET", "POST", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"]
    }
})

detector = VisionDetector(MODEL_PATH, conf_thres=CONF_THRES)

# ✅ Throttle auto-snapshots: save at most once every N seconds
AUTO_SNAP_INTERVAL = int(os.getenv("AUTO_SNAP_INTERVAL", "10"))  # seconds
_last_auto_snap_time = 0

def now_ms():
    return int(time.time() * 1000)

def time_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def read_node():
    return rtdb_ref(FIREBASE_NODE).get() or {}

def update_node(updates: dict):
    rtdb_ref(FIREBASE_NODE).update(updates)

def push_log(log_type: str, message: str):
    # /YOLO_Hel/logs/<pushId>
    rtdb_ref(f"{FIREBASE_NODE}/logs").push({
        "type": log_type,
        "message": message,
        "ts": now_ms(),
        "time": time_str()
    })

def public_base_url():
    """
    ✅ Best practice:
    Set PUBLIC_BASE_URL in backend .env => http://localhost:5000
    If not set, we build from request host.
    """
    u = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")
    if u:
        return u
    # fallback - normalize 127.0.0.1 to localhost for better CORS compatibility
    base = request.host_url.rstrip("/")
    base = base.replace("http://127.0.0.1:", "http://localhost:")
    base = base.replace("https://127.0.0.1:", "https://localhost:")
    return base

def push_snapshot_to_firebase(filename: str, label: str = "", meta: dict | None = None):
    if meta is None:
        meta = {}

    full_url = f"{public_base_url()}/snapshots/{filename}"

    rtdb_ref(f"{FIREBASE_NODE}/snapshots").push({
        # ✅ Store FULL URL so frontend never gets 404 due to missing base
        "url": full_url,
        # also store filename if you want
        "file": filename,
        "ts": now_ms(),
        "time": time_str(),
        "label": label,
        **meta
    })

def compute_accident(db_data: dict):
    ax = float(db_data.get("MPU_Ax", 0) or 0)
    ay = float(db_data.get("MPU_Ay", 0) or 0)
    az = float(db_data.get("MPU_Az", 0) or 0)
    gf = float(db_data.get("MPU_GForce", 0) or 0)

    axis_low = (abs(ax) < AX_LOW and abs(ay) < AY_LOW and abs(az) < AZ_LOW)
    gforce_low = (gf > 0 and gf < GFORCE_LOW_THRES)
    gforce_high = (gf > GFORCE_HIGH_THRES)

    accident = 1 if (axis_low or gforce_low or gforce_high) else 0
    event = "Accident" if accident else "None"
    return accident, event

@app.get("/api/status")
def api_status():
    return jsonify({
        "online": True,
        "ts": now_ms(),
        "snap_dir": SNAP_DIR,
        "node": FIREBASE_NODE
    })

@app.post("/api/predict")
def api_predict():
    try:
        data = request.get_json(silent=True) or {}
        image_data = data.get("image")
        if not image_data:
            return jsonify({"error": "No image data provided"}), 400

        if image_data.startswith("data:image"):
            image_data = image_data.split(",")[1]

        frame = cv2.imdecode(np.frombuffer(base64.b64decode(image_data), np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            return jsonify({"error": "Failed to decode image"}), 400

        annotated, flags = detector.infer(frame)

        db_data = read_node()
        alcohol = int(db_data.get("Alcohol", 0) or 0)

        accident, mpu_event = compute_accident(db_data)

        helmet_violation = 1 if flags.get("helmet_violation", False) else 0
        mobile = 1 if flags.get("mobile_present", False) else 0
        babyTank = 1 if flags.get("baby_present", False) else 0

        relay = 0 if (alcohol == 1 or helmet_violation == 1) else 1
        ignition = "OFF" if relay == 0 else "ON"

        # ✅ Update keys used by dashboard
        update_node({
            "Helmet": helmet_violation,
            "Mobile": mobile,
            "BabyTank": babyTank,
            "Alcohol": alcohol,
            "MPU": accident,
            "MPU_Event": mpu_event,
            "Relay": relay,
            "IgnitionStatus": ignition
        })

        # ✅ Optional logs (only when violation happens)
        if helmet_violation == 1:
            push_log("ALERT", "Helmet NOT detected. Ignition blocked.")
        if mobile == 1:
            push_log("ALERT", "Mobile usage detected while riding.")
        if babyTank == 1:
            push_log("ALERT", "Baby/Tank-seat passenger detected.")
        if alcohol == 1:
            push_log("ALERT", "Alcohol detected. Ignition blocked.")
        if accident == 1:
            push_log("ALERT", f"MPU event: {mpu_event}")
            # 🚨 Send Telegram notification on accident
            send_accident_alert(extra=db_data)

        # Encode annotated image to base64 for frontend display
        _, buffer = cv2.imencode('.jpg', annotated)
        annotated_base64 = base64.b64encode(buffer).decode('utf-8')
        annotated_url = f"data:image/jpeg;base64,{annotated_base64}"

        # ✅ Auto-save snapshot on any violation (throttled)
        snapshot_url = None
        has_violation = (helmet_violation == 1 or mobile == 1 or babyTank == 1 or alcohol == 1 or accident == 1)
        global _last_auto_snap_time
        now = time.time()
        if has_violation and (now - _last_auto_snap_time) >= AUTO_SNAP_INTERVAL:
            try:
                fname = f"snap_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.jpg"
                fpath = os.path.join(SNAP_DIR, fname)
                cv2.imwrite(fpath, annotated)
                vlabel = []
                if helmet_violation: vlabel.append("NoHelmet")
                if mobile: vlabel.append("Mobile")
                if babyTank: vlabel.append("Baby")
                if alcohol: vlabel.append("Alcohol")
                if accident: vlabel.append("Accident")
                snap_label = " | ".join(vlabel)
                snap_meta = {
                    "Helmet": helmet_violation,
                    "Mobile": mobile,
                    "BabyTank": babyTank,
                    "Alcohol": alcohol,
                    "Accident": accident,
                    "persons": int(flags.get("person_count", 0)),
                    "conf": round(float(flags.get("confidence", 0.0)), 2),
                    "auto": True
                }
                push_snapshot_to_firebase(fname, label=snap_label, meta=snap_meta)
                snapshot_url = f"{public_base_url()}/snapshots/{fname}"
                _last_auto_snap_time = now
                print(f"[AUTO-SNAP] Saved violation snapshot: {fname} ({snap_label})")
            except Exception as snap_err:
                print(f"[AUTO-SNAP] Error: {repr(snap_err)}")

        return jsonify({
            "success": True,
            "predictions": {
                "person_count": int(flags.get("person_count", 0)),
                "helmet_violation": helmet_violation,
                "phone_detected": mobile,
                "baby_detected": babyTank
            },
            "confidence": float(flags.get("confidence", 0.0)),
            "relay": relay,
            "ignition": ignition,
            "timestamp": time.time(),
            "annotated_image": annotated_url,
            "snapshot_saved": snapshot_url is not None,
            "snapshot_url": snapshot_url
        })

    except Exception as e:
        print("Prediction error:", repr(e))
        return jsonify({"error": f"Prediction failed: {str(e)}"}), 500

@app.post("/api/save_snapshot")
def api_save_snapshot():
    """
    Saves snapshot to SNAP_DIR and pushes FULL URL to Firebase.
    """
    try:
        print("[SNAPSHOT] Received save request")
        data = request.get_json(silent=True) or {}
        image_data = data.get("image")
        if not image_data:
            print("[SNAPSHOT] ERROR: No image data provided")
            return jsonify({"error": "No image provided"}), 400

        label = str(data.get("label", "") or "")
        meta = data.get("meta", {}) or {}

        # Remove data URI prefix if present
        if image_data.startswith("data:image"):
            image_data = image_data.split(",")[1]

        # Decode base64 to image
        print(f"[SNAPSHOT] Decoding image... (base64 length: {len(image_data)})")
        try:
            img_bytes = base64.b64decode(image_data)
            img_array = np.frombuffer(img_bytes, np.uint8)
            frame = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
        except Exception as decode_err:
            print(f"[SNAPSHOT] Decode error: {repr(decode_err)}")
            return jsonify({"error": f"Image decode failed: {str(decode_err)}"}), 400

        if frame is None:
            print("[SNAPSHOT] ERROR: cv2.imdecode returned None")
            return jsonify({"error": "Failed to decode image - invalid format"}), 400

        # Generate unique filename
        fname = f"snap_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.jpg"
        fpath = os.path.join(SNAP_DIR, fname)

        # Save to disk
        print(f"[SNAPSHOT] Saving to: {fpath}")
        if not cv2.imwrite(fpath, frame):
            print("[SNAPSHOT] ERROR: cv2.imwrite failed")
            return jsonify({"error": "Failed to save file to disk"}), 500

        # Verify file was saved
        if not os.path.exists(fpath):
            print("[SNAPSHOT] ERROR: File does not exist after save")
            return jsonify({"error": "File not found after save"}), 500

        file_size = os.path.getsize(fpath)
        print(f"[SNAPSHOT] Saved successfully: {fname} ({file_size} bytes)")

        # Push to Firebase
        try:
            push_snapshot_to_firebase(fname, label=label, meta=meta)
            print(f"[SNAPSHOT] Pushed to Firebase: {fname}")
        except Exception as fb_err:
            print(f"[SNAPSHOT] Firebase push error: {repr(fb_err)}")
            # Continue even if Firebase fails - file is saved locally

        full_url = f"{public_base_url()}/snapshots/{fname}"
        print(f"[SNAPSHOT] Success! URL: {full_url}")
        return jsonify({"success": True, "filename": fname, "url": full_url, "size": file_size})

    except Exception as e:
        print(f"[SNAPSHOT] ERROR: {repr(e)}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

# ✅ Serve snapshots
@app.get("/snapshots/<path:filename>")
def serve_snapshot(filename):
    try:
        print(f"[SERVE] Serving snapshot: {filename}")
        fpath = os.path.join(SNAP_DIR, filename)
        if not os.path.exists(fpath):
            print(f"[SERVE] ERROR: File not found: {fpath}")
            return jsonify({"error": "File not found"}), 404
        return send_from_directory(SNAP_DIR, filename)
    except Exception as e:
        print(f"[SERVE] ERROR: {repr(e)}")
        return jsonify({"error": str(e)}), 500

# ✅ Check if snapshot file exists
@app.get("/api/snapshot_exists/<path:filename>")
def api_snapshot_exists(filename):
    """Check if a snapshot file exists on disk"""
    try:
        fpath = os.path.join(SNAP_DIR, filename)
        exists = os.path.exists(fpath)
        size = os.path.getsize(fpath) if exists else 0
        return jsonify({
            "exists": exists,
            "filename": filename,
            "size": size,
            "path": fpath
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ✅ extra aliases (optional)
@app.get("/uploads/snapshots/<path:filename>")
def serve_snapshot_uploads(filename):
    return send_from_directory(SNAP_DIR, filename)

@app.get("/static/snapshots/<path:filename>")
def serve_snapshot_static(filename):
    return send_from_directory(SNAP_DIR, filename)

if __name__ == "__main__":
    print("Flask server running on http://127.0.0.1:5000")
    print("SNAP_DIR:", SNAP_DIR)
    print("FIREBASE_NODE:", FIREBASE_NODE)

    # 🔔 Start Firebase listener for MPU changes (from ESP32/hardware)
    start_firebase_mpu_listener()

    app.run(host="0.0.0.0", port=5000, debug=True)
