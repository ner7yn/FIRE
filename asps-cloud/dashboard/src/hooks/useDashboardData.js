import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";

export default function useDashboardData(token, refreshKey, onUnauthorized) {
  const [summary, setSummary] = useState(null);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [apiConnected, setApiConnected] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      setSummary(null);
      setDevices([]);
      setApiConnected(false);
      return undefined;
    }

    let active = true;
    const load = async () => {
      try {
        const [nextSummary, response] = await Promise.all([
          apiRequest(token, "/api/dashboard"),
          apiRequest(token, "/api/devices?limit=200")
        ]);
        if (!active) return;
        setSummary(nextSummary);
        setDevices(response.rows || []);
        setApiConnected(true);
        setLoadError("");
      } catch (error) {
        if (!active) return;
        if (error.status === 401) onUnauthorized();
        else {
          setApiConnected(false);
          setLoadError(error.message);
        }
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    setLoading(true);
    load();
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, refreshKey, onUnauthorized]);

  return {
    summary,
    devices,
    loading,
    refreshing,
    setRefreshing,
    apiConnected,
    loadError
  };
}
