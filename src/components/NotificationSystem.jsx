import React, { useState, useEffect } from "react";
import { X, Shield, AlertTriangle, Phone, Baby } from "lucide-react";

function NotificationSystem({ rtdb }) {
  const [notifications, setNotifications] = useState([]);

  useEffect(() => {
    const next = [];

    if (Number(rtdb.Helmet || 0) === 1) {
      next.push({
        id: "helmet-violation",
        type: "danger",
        title: "Helmet Violation Detected",
        message: "Rider is not wearing a helmet",
        icon: Shield,
        timestamp: new Date(),
      });
    }

    if (Number(rtdb.Mobile || 0) === 1) {
      next.push({
        id: "mobile-detected",
        type: "warning",
        title: "Mobile Usage Detected",
        message: "Phone detected while riding",
        icon: Phone,
        timestamp: new Date(),
      });
    }

    if (Number(rtdb.BabyTank || 0) === 1) {
      next.push({
        id: "baby-detected",
        type: "warning",
        title: "Baby / Tank Seat Detected",
        message: "Unusual passenger detected",
        icon: Baby,
        timestamp: new Date(),
      });
    }

    if (Number(rtdb.Alcohol || 0) === 1) {
      next.push({
        id: "alcohol-detection",
        type: "danger",
        title: "Alcohol Detected",
        message: "Alcohol consumption detected",
        icon: AlertTriangle,
        timestamp: new Date(),
      });
    }

    if (Number(rtdb.MPU || 0) === 1) {
      next.push({
        id: "accident-detected",
        type: "danger",
        title: "Accident Detected",
        message: "Sudden impact or movement detected",
        icon: AlertTriangle,
        timestamp: new Date(),
      });
    }

    if (Number(rtdb.Relay || 0) === 0) {
      next.push({
        id: "ignition-off",
        type: "danger",
        title: "Ignition Disabled",
        message: "Ignition is OFF due to violation/alcohol",
        icon: AlertTriangle,
        timestamp: new Date(),
      });
    }

    setNotifications((prev) => {
      const prevIds = prev.map((n) => n.id).sort();
      const nextIds = next.map((n) => n.id).sort();
      if (JSON.stringify(prevIds) !== JSON.stringify(nextIds)) return next;
      return prev;
    });
  }, [rtdb]);

  const removeNotification = (id) => {
    setNotifications((p) => p.filter((n) => n.id !== id));
  };

  if (!notifications.length) return null;

  return (
    <div className="notification">
      {notifications.map((n) => {
        const Icon = n.icon;
        return (
          <div
            key={n.id}
            className="notification-item"
            style={{
              background: getBackgroundColor(n.type),
              borderColor: getBorderColor(n.type),
            }}
          >
            <div className="notification-content">
              <Icon style={{ color: getIconColor(n.type), flexShrink: 0, marginTop: 2 }} size={20} />
              <div className="notification-body">
                <h4 className="notification-title" style={{ color: getTextColor(n.type) }}>
                  {n.title}
                </h4>
                <p className="notification-message">{n.message}</p>
                <p className="notification-time">{n.timestamp.toLocaleTimeString()}</p>
              </div>
              <button onClick={() => removeNotification(n.id)} className="close-btn">
                <X size={16} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function getBackgroundColor(type) {
  return {
    danger: "rgba(239, 68, 68, 0.2)",
    warning: "rgba(245, 158, 11, 0.2)",
    info: "rgba(59, 130, 246, 0.2)",
    success: "rgba(16, 185, 129, 0.2)",
  }[type] || "rgba(59, 130, 246, 0.2)";
}
function getBorderColor(type) {
  return {
    danger: "rgba(239, 68, 68, 0.35)",
    warning: "rgba(245, 158, 11, 0.35)",
    info: "rgba(59, 130, 246, 0.35)",
    success: "rgba(16, 185, 129, 0.35)",
  }[type] || "rgba(59, 130, 246, 0.35)";
}
function getIconColor(type) {
  return {
    danger: "#f87171",
    warning: "#fbbf24",
    info: "#60a5fa",
    success: "#34d399",
  }[type] || "#60a5fa";
}
function getTextColor(type) {
  return {
    danger: "#fca5a5",
    warning: "#fcd34d",
    info: "#93c5fd",
    success: "#6ee7b7",
  }[type] || "#93c5fd";
}

export default NotificationSystem;
