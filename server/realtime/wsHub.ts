import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';

export interface RealtimeMessage {
  type: string;
  eventId?: string;
  payload?: Record<string, unknown>;
  timestamp: string;
}

class WebSocketHub {
  private wss: WebSocketServer | null = null;

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (socket) => {
      const hello: RealtimeMessage = {
        type: 'connection.established',
        payload: { clients: this.wss?.clients.size || 1 },
        timestamp: new Date().toISOString(),
      };
      socket.send(JSON.stringify(hello));

      socket.on('error', () => {
        // Ignore transient client disconnect errors
      });
    });
  }

  broadcast(message: RealtimeMessage): void {
    if (!this.wss) return;
    const raw = JSON.stringify(message);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }

  getClientCount(): number {
    return this.wss ? this.wss.clients.size : 0;
  }
}

export const wsHub = new WebSocketHub();
