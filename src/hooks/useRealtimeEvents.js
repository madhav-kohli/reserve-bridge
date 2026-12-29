import { useEffect, useRef, useState } from "react";
function useRealtimeEvents(onEvent) {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState(null);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;
  useEffect(() => {
    let socket = null;
    let reconnectTimer = null;
    let unmounted = false;
    const seenEventIds = /* @__PURE__ */ new Set();
    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${protocol}//${window.location.host}/ws`;
      socket = new WebSocket(url);
      socket.onopen = () => {
        if (!unmounted) setConnected(true);
      };
      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data);
          if (parsed.eventId) {
            if (seenEventIds.has(parsed.eventId)) return;
            seenEventIds.add(parsed.eventId);
            if (seenEventIds.size > 200) {
              const first = seenEventIds.values().next().value;
              if (first) seenEventIds.delete(first);
            }
          }
          if (!unmounted) {
            setLastEvent(parsed);
            if (parsed.type !== "connection.established") {
              callbackRef.current(parsed);
            }
          }
        } catch {
        }
      };
      socket.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        reconnectTimer = setTimeout(connect, 2500);
      };
      socket.onerror = () => {
        socket?.close();
      };
    };
    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);
  return { connected, lastEvent };
}
export {
  useRealtimeEvents
};
