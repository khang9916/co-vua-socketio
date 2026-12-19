const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function serializeRoom(room) {
  return {
    code: room.code,
    mode: room.mode,
    teamA: room.teamA,
    teamB: room.teamB,
    speed: room.speed,
    paused: room.paused,
    matchSeed: room.matchSeed,
    playersCount: room.players.size
  };
}

io.on('connection', (socket) => {
  socket.on('room:create', (cfg = {}) => {
    const code = makeCode();
    const room = {
      code,
      hostId: socket.id,
      players: new Map([[socket.id, { id: socket.id, role: 'player' }]]),
      mode: cfg.mode || '2v2',
      teamA: cfg.teamA || ['saitama', 'aya'],
      teamB: cfg.teamB || ['florentino', 'mahoraga'],
      speed: 1,
      paused: false,
      matchSeed: Date.now()
    };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('room:joined', { code, isHost: true, state: serializeRoom(room) });
  });

  socket.on('room:join', ({ code, asSpectator = false }) => {
    const key = String(code || '').toUpperCase().trim();
    const room = rooms.get(key);
    if (!room) return socket.emit('room:error', 'Không tìm thấy phòng.');
    room.players.set(socket.id, { id: socket.id, role: asSpectator ? 'spectator' : 'player' });
    socket.join(key);
    socket.emit('room:joined', { code: key, isHost: room.hostId === socket.id, state: serializeRoom(room) });
    io.to(key).emit('room:roster', { count: room.players.size });
  });

  socket.on('match:control', ({ code, action, payload }) => {
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (action === 'config' && payload) {
      room.mode = payload.mode || room.mode;
      room.teamA = payload.teamA || room.teamA;
      room.teamB = payload.teamB || room.teamB;
    } else if (action === 'speed' && payload) {
      room.speed = payload.speed === 2 ? 2 : 1;
    } else if (action === 'pause') {
      room.paused = !room.paused;
    } else if (action === 'restart') {
      room.matchSeed = Date.now();
      room.paused = false;
    }
    io.to(code).emit('match:control', { action, payload, state: serializeRoom(room) });
  });

  socket.on('skill:cast', ({ code, slot, side, index }) => {
    const room = rooms.get(code);
    if (!room) return;
    io.to(code).emit('skill:cast', { slot, side, index, by: socket.id });
  });

  socket.on('match:sync', ({ code, snapshot }) => {
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    socket.to(code).emit('match:sync', snapshot);
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms.entries()) {
      if (!room.players.has(socket.id)) continue;
      room.players.delete(socket.id);
      if (room.hostId === socket.id) {
        const next = room.players.keys().next().value;
        room.hostId = next || null;
      }
      if (room.players.size === 0) rooms.delete(code);
      else io.to(code).emit('room:roster', { count: room.players.size });
    }
  });
});

server.listen(PORT, () => console.log(`Arena server running on :${PORT}`));
