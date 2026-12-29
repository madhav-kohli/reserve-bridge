import { WebSocket, WebSocketServer } from "ws";
class WebSocketHub {
  wss = null;
  attach(server) {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: "/ws" });
    this.wss.on("error", (err) => {
      console.error("[ReserveBridge WS] Server error:", err instanceof Error ? err.message : err);
    });
    this.wss.on("connection", (socket) => {
      const hello = {
        type: "connection.established",
        payload: { clients: this.wss?.clients.size || 1 },
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
      socket.send(JSON.stringify(hello));
      socket.on("error", () => {
      });
    });
  }
  broadcast(message) {
    if (!this.wss) return;
    const raw = JSON.stringify(message);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }
  getClientCount() {
    return this.wss ? this.wss.clients.size : 0;
  }
}
const wsHub = new WebSocketHub();
export {
  wsHub
};
