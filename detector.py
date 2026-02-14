import os
import cv2
from ultralytics import YOLO

class VisionDetector:
    def __init__(self, model_path: str, conf_thres: float = 0.35):
        base_dir = os.path.dirname(__file__)

        self.custom_model = YOLO(model_path)

        coco_path = os.path.join(base_dir, "models", "yolov8n.pt")
        self.person_model = YOLO(coco_path)

        self.conf = conf_thres

        print("CUSTOM MODEL PATH:", model_path)
        print("CUSTOM MODEL NAMES:", self.custom_model.names)
        print("COCO PERSON MODEL PATH:", coco_path)
        print("PERSON MODEL LOADED (COCO)")

    def infer(self, frame):
        helmet_detected = False
        mobile_detected = False
        baby_detected = False
        person_count = 0
        max_conf = 0.0

        annotated = frame.copy()

        # ---------- PERSON DETECTION ----------
        pres = self.person_model(frame, conf=0.4)[0]
        if pres.boxes is not None and len(pres.boxes) > 0:
            for b in pres.boxes:
                cls = int(b.cls[0])
                label = pres.names[cls]
                conf = float(b.conf[0])
                if conf > max_conf:
                    max_conf = conf

                if label == "person":
                    person_count += 1
                    x1, y1, x2, y2 = map(int, b.xyxy[0])
                    cv2.rectangle(annotated, (x1, y1), (x2, y2), (255, 255, 0), 3)
                    cv2.putText(
                        annotated,
                        f"PERSON {conf:.2f}",
                        (x1, y1 - 10),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.7,
                        (255, 255, 0),
                        2
                    )

        # ---------- CUSTOM DETECTION ----------
        cres = self.custom_model(frame, conf=self.conf)[0]
        if cres.boxes is not None and len(cres.boxes) > 0:
            for b in cres.boxes:
                cls = int(b.cls[0])
                conf = float(b.conf[0])
                label = str(cres.names[cls]).lower()

                if conf < self.conf:
                    continue

                if conf > max_conf:
                    max_conf = conf

                x1, y1, x2, y2 = map(int, b.xyxy[0])

                if "helmet" in label:
                    helmet_detected = True
                    color = (0, 255, 0)
                    text = "HELMET"

                elif "phone" in label or "mobile" in label:
                    mobile_detected = True
                    color = (0, 140, 255)
                    text = "MOBILE"

                elif "baby" in label:
                    baby_detected = True
                    color = (255, 0, 255)
                    text = "BABY"

                else:
                    continue

                cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 3)
                cv2.putText(
                    annotated,
                    f"{text} {conf:.2f}",
                    (x1, y1 - 10),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    color,
                    2
                )

        # ---------- HELMET VIOLATION LOGIC (NO RED OVERLAY DRAWING) ----------
        person_present = person_count > 0
        helmet_violation = person_present and (not helmet_detected)

        return annotated, {
            "person_count": person_count,
            "person_present": person_present,
            "helmet_present": helmet_detected,
            "helmet_violation": helmet_violation,
            "mobile_present": mobile_detected,
            "baby_present": baby_detected,
            "confidence": max_conf
        }
