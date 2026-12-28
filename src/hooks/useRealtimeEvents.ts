import { useEffect, useRef, useState } from 'react';

export interface RealtimeEvent {
  type: string;
  eventId?: string;
  payload?: Record<string, unknown>;
  timestamp: string;
}

export function useRealtimeEvents(onEvent: (event: RealtimeEvent) => void) {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<RealtimeEvent | null>(null);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;
    const seenEventIds = new Set<string>();

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      socket = new WebSocket(url);

      socket.onopen = () => {
        if (!unmounted) setConnected(true);
      };

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as RealtimeEvent;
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
            if (parsed.type !== 'connection.established') {
              callbackRef.current(parsed);
            }
          }
        } catch {
          // Ignore malformed payloads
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
