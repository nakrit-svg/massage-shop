/**
 * Lightweight Server-Sent Events (SSE) hub for real-time Staff Dashboard updates
 * Visual alerts only (no audio/buzzer).
 */
const clients = new Set();

function addClient(res) {
  clients.add(res);
  res.on('close', () => {
    clients.delete(res);
  });
}

function broadcast(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(data);
    } catch (_) {
      clients.delete(res);
    }
  }
}

module.exports = {
  addClient,
  broadcast
};
