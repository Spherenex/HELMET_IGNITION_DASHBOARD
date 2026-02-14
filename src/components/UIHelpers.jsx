import React from "react";
import { Loader2, Wifi, WifiOff, AlertCircle } from "lucide-react";

function StatusIndicator({ status, className = "" }) {
  if (status === null) {
    return (
      <div className={`status-ind ${className}`}>
        <Loader2 className="spin" size={16} />
        <span>Connecting...</span>
      </div>
    );
  }

  return (
    <div className={`status-ind ${className}`}>
      {status ? (
        <>
          <Wifi className="ok" size={16} />
          <span className="ok">Online</span>
        </>
      ) : (
        <>
          <WifiOff className="bad" size={16} />
          <span className="bad">Offline</span>
        </>
      )}
    </div>
  );
}

function ErrorBoundary({ children, fallback }) {
  const [hasError, setHasError] = React.useState(false);

  React.useEffect(() => {
    const handleError = () => setHasError(true);
    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleError);
    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleError);
    };
  }, []);

  if (hasError) {
    return (
      fallback || (
        <div className="error-box">
          <AlertCircle size={40} />
          <h3>Something went wrong</h3>
          <button onClick={() => setHasError(false)} className="btn btn-primary">
            Try Again
          </button>
        </div>
      )
    );
  }
  return children;
}

export { StatusIndicator, ErrorBoundary };
