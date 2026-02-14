import os
import firebase_admin
from firebase_admin import credentials, db
from dotenv import load_dotenv

# ✅ make sure backend/.env is loaded no matter which script runs
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

def init_firebase():
    if firebase_admin._apps:
        return

    cred_path = os.path.join(os.path.dirname(__file__), "serviceAccountKey.json")
    if not os.path.exists(cred_path):
        raise FileNotFoundError("backend/serviceAccountKey.json missing")

    database_url = os.getenv("FIREBASE_DATABASE_URL")
    if not database_url:
        raise ValueError("FIREBASE_DATABASE_URL missing in backend/.env")

    cred = credentials.Certificate(cred_path)
    firebase_admin.initialize_app(cred, {"databaseURL": database_url})

def rtdb_ref(path: str):
    init_firebase()
    return db.reference(path)
