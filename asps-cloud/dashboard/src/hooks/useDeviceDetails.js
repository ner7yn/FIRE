import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";

const JOURNAL_PAGE_SIZE = 500;

async function fetchJournalRows(token, path, sequenceField, direction, cursor = null) {
  const rows = [];
  let nextCursor = cursor;

  while (true) {
    const params = new URLSearchParams({ limit: String(JOURNAL_PAGE_SIZE), order: "sequence" });
    if (nextCursor !== null) params.set(`${direction}Sequence`, nextCursor);
    const response = await apiRequest(token, `${path}?${params}`);
    const page = response.rows || [];
    rows.push(...page);
    if (page.length < JOURNAL_PAGE_SIZE) break;

    const sequence = String(page[page.length - 1][sequenceField]);
    if (!/^\d+$/.test(sequence) || sequence === nextCursor) {
      throw new Error("Не удалось продолжить загрузку журнала");
    }
    nextCursor = sequence;
  }

  return {
    rows,
    nextCursor: direction === "before"
      ? String(rows[0]?.[sequenceField] ?? cursor ?? 0)
      : String(rows.at(-1)?.[sequenceField] ?? cursor ?? 0)
  };
}

function mergeJournalRows(existing, incoming) {
  const rowsById = new Map(existing.map((row) => [row.id, row]));
  for (const row of incoming) rowsById.set(row.id, row);
  return [...rowsById.values()];
}

export default function useDeviceDetails(token, deviceId, refreshKey, onUnauthorized) {
  const [details, setDetails] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const previousDeviceId = useRef(deviceId);

  useEffect(() => {
    if (!token || !deviceId) {
      setDetails(null);
      setDetailLoading(false);
      setDetailError("");
      return undefined;
    }

    if (previousDeviceId.current !== deviceId) {
      setDetails(null);
      setDetailError("");
      previousDeviceId.current = deviceId;
    }

    let active = true;
    let historyLoaded = false;
    let loading = false;
    let eventCursor = "0";
    let errorCursor = "0";
    const load = async () => {
      if (loading) return;
      loading = true;
      const loadFullHistory = !historyLoaded;
      try {
        const [device, metricResponse, eventResponse, errorResponse] = await Promise.all([
          apiRequest(token, `/api/devices/${deviceId}`),
          apiRequest(token, `/api/devices/${deviceId}/metrics?limit=120`),
          fetchJournalRows(
            token,
            `/api/devices/${deviceId}/events`,
            "event_sequence",
            loadFullHistory ? "before" : "after",
            loadFullHistory ? null : eventCursor
          ),
          fetchJournalRows(
            token,
            `/api/devices/${deviceId}/errors`,
            "error_sequence",
            loadFullHistory ? "before" : "after",
            loadFullHistory ? null : errorCursor
          )
        ]);
        if (!active) return;
        setDetails((previous) => ({
          device,
          metrics: (metricResponse.rows || []).reverse(),
          events: loadFullHistory
            ? eventResponse.rows
            : mergeJournalRows(previous?.events || [], eventResponse.rows),
          errors: loadFullHistory
            ? errorResponse.rows
            : mergeJournalRows(previous?.errors || [], errorResponse.rows)
        }));
        eventCursor = eventResponse.nextCursor;
        errorCursor = errorResponse.nextCursor;
        historyLoaded = true;
        setDetailError("");
      } catch (error) {
        if (!active) return;
        if (error.status === 401) onUnauthorized();
        else setDetailError(error.message);
      } finally {
        loading = false;
        if (active) setDetailLoading(false);
      }
    };

    setDetailLoading(true);
    load();
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, deviceId, refreshKey, onUnauthorized]);

  return { details, detailLoading, detailError };
}
