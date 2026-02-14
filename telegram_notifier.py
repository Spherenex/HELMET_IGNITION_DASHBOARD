# telegram_notifier.py — Send Telegram alerts when accident (MPU=1) is detected
import os
import time
import threading
import requests
import logging
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

logger = logging.getLogger(__name__)

# ━━━ Telegram Bot Configuration ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# Change these values to use a different Telegram bot or chat:
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "8584685851:AAF0I3KySf1cCPOkz4myRNcD0t9hzfmd0j8")
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID", "6333513741")
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

# Debounce: don't send more than one notification within this window (seconds)
TELEGRAM_COOLDOWN = int(os.getenv("TELEGRAM_COOLDOWN", "60"))

_last_sent_time = 0
_lock = threading.Lock()


def _is_configured() -> bool:
    return bool(TELEGRAM_BOT_TOKEN) and bool(TELEGRAM_CHAT_ID)


def send_telegram_message(text: str) -> bool:
    """Send a text message via the Telegram Bot API (with cooldown)."""
    global _last_sent_time

    if not _is_configured():
        logger.warning("[TELEGRAM] Bot token or chat ID not configured — skipping.")
        return False

    with _lock:
        now = time.time()
        if now - _last_sent_time < TELEGRAM_COOLDOWN:
            logger.info("[TELEGRAM] Cooldown active — skipping duplicate notification.")
            return False
        _last_sent_time = now

    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
    payload = {
        "chat_id": TELEGRAM_CHAT_ID,
        "text": text,
        "parse_mode": "HTML",
    }

    try:
        resp = requests.post(url, json=payload, timeout=10)
        if resp.status_code == 200:
            logger.info("[TELEGRAM] Notification sent successfully.")
            print("[TELEGRAM] ✅ Notification sent successfully.")
            return True
        else:
            logger.error(f"[TELEGRAM] API error {resp.status_code}: {resp.text}")
            print(f"[TELEGRAM] ❌ API error {resp.status_code}: {resp.text}")
            return False
    except Exception as e:
        logger.error(f"[TELEGRAM] Send failed: {e}")
        print(f"[TELEGRAM] ❌ Send failed: {e}")
        return False


def send_telegram_location(lat: float, lon: float) -> bool:
    """Send an interactive map pin via Telegram so the user can tap to open Google Maps."""
    if not _is_configured():
        return False

    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendLocation"
    payload = {
        "chat_id": TELEGRAM_CHAT_ID,
        "latitude": lat,
        "longitude": lon,
    }

    try:
        resp = requests.post(url, json=payload, timeout=10)
        if resp.status_code == 200:
            print(f"[TELEGRAM] 📍 Location sent: {lat}, {lon}")
            return True
        else:
            print(f"[TELEGRAM] ❌ Location API error {resp.status_code}: {resp.text}")
            return False
    except Exception as e:
        print(f"[TELEGRAM] ❌ Location send failed: {e}")
        return False


def send_accident_alert(extra: dict | None = None):
    """
    Send an accident alert with sensor details + interactive Google Maps location.
    """
    if extra is None:
        extra = {}

    gforce = extra.get("MPU_GForce", "N/A")
    ax = extra.get("MPU_Ax", "N/A")
    ay = extra.get("MPU_Ay", "N/A")
    az = extra.get("MPU_Az", "N/A")
    event = extra.get("MPU_Event", "Accident")

    # GPS can be nested under extra["GPS"]["lat"]/["lon"] or flat
    gps = extra.get("GPS", {})
    if isinstance(gps, dict) and gps:
        lat = gps.get("lat", None)
        lon = gps.get("lon", None)
    else:
        lat = extra.get("Latitude", extra.get("lat", None))
        lon = extra.get("Longitude", extra.get("lon", None))

    print(f"[TELEGRAM] GPS data → GPS node: {gps}, lat: {lat}, lon: {lon}")

    lines = [
        "🚨 <b>ACCIDENT DETECTED!</b> 🚨",
        "",
        f"<b>Event:</b> {event}",
        f"<b>G-Force:</b> {gforce}",
        f"<b>Accel X:</b> {ax}",
        f"<b>Accel Y:</b> {ay}",
        f"<b>Accel Z:</b> {az}",
        "",
        f"⏰ <b>Time:</b> {time.strftime('%Y-%m-%d %H:%M:%S')}",
        "",
        "⚠️ Please check on the rider immediately!",
    ]

    text = "\n".join(lines)
    msg_sent = send_telegram_message(text)

    # Send interactive map pin so user can tap to open Google Maps
    if lat is not None and lon is not None:
        try:
            lat_f = float(lat)
            lon_f = float(lon)
            if lat_f != 0 and lon_f != 0:
                send_telegram_location(lat_f, lon_f)
        except (ValueError, TypeError):
            print(f"[TELEGRAM] ⚠️ Invalid GPS coordinates: {lat}, {lon}")

    return msg_sent


# ─── Firebase listener (runs in a background thread) ───────────────────
_listener_started = False


def _firebase_mpu_listener(event):
    """Called by Firebase whenever YOLO_Hel/MPU changes."""
    try:
        value = event.data
        print(f"[TELEGRAM] Firebase MPU changed → {value}")

        if str(value) == "1":
            # Fetch full node for extra context
            from firebase_admin_init import rtdb_ref
            node_name = os.getenv("FIREBASE_NODE", "YOLO_Hel")
            db_data = rtdb_ref(node_name).get() or {}
            send_accident_alert(extra=db_data)
    except Exception as e:
        print(f"[TELEGRAM] Listener error: {e}")


def start_firebase_mpu_listener():
    """
    Attach a real-time listener on YOLO_Hel/MPU so we get notified
    even if the value is set by the ESP32/hardware directly.
    """
    global _listener_started
    if _listener_started:
        return

    if not _is_configured():
        print("[TELEGRAM] Skipping Firebase listener — Telegram not configured.")
        return

    try:
        from firebase_admin_init import rtdb_ref
        node_name = os.getenv("FIREBASE_NODE", "YOLO_Hel")
        ref = rtdb_ref(f"{node_name}/MPU")
        ref.listen(_firebase_mpu_listener)
        _listener_started = True
        print(f"[TELEGRAM] 🔔 Firebase listener active on {node_name}/MPU")
    except Exception as e:
        print(f"[TELEGRAM] ❌ Failed to start Firebase listener: {e}")
