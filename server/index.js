const express   = require('express');
const http      = require('http');
const WebSocket = require('ws');
const path      = require('path');
const { v4: uuidv4 } = require('uuid');
const multer    = require('multer');
const fs        = require('fs');

const app    = express();
const server = http.createServer(app);
const wss    = new WebSocket.Server({ server });

const PORT = process.env.PORT || 5000;

// ── Uploads folder ──────────────────────────────────────
const uploadDir = path.join(__dirname, '../public/uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadDir),
  filename:    (_, file, cb) => cb(null, uuidv4() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } }); // 10MB

// ── Static files ────────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));
app.use('/uploads', express.static(uploadDir));

// ── In-memory state ─────────────────────────────────────
const users    = new Map(); // socketId → { id, username, avatar, color, room, status }
const rooms    = new Map(); // roomName → { name, description, createdAt, messages[] }
const dmHistory= new Map(); // "userA|userB" → messages[]

// Default rooms
['general', 'random', 'tech', 'announcements'].forEach(name => {
  rooms.set(name, {
    name,
    description: getRoomDesc(name),
    createdAt: new Date().toISOString(),
    messages: []
  });
});

function getRoomDesc(name) {
  const desc = { general:'General chat for everyone', random:'Random topics & fun', tech:'Tech discussions', announcements:'Important announcements' };
  return desc[name] || 'Chat room';
}

// ── File upload endpoint ─────────────────────────────────
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  res.json({
    url:      `/uploads/${req.file.filename}`,
    filename:  req.file.originalname,
    mimetype:  req.file.mimetype,
    size:      req.file.size
  });
});

// ── Helper: broadcast to room ────────────────────────────
function broadcastToRoom(room, data, excludeId = null) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client.readyState !== WebSocket.OPEN) return;
    const u = users.get(client.id);
    if (u && u.room === room && client.id !== excludeId) client.send(msg);
  });
}

function sendTo(socketId, data) {
  wss.clients.forEach(client => {
    if (client.id === socketId && client.readyState === WebSocket.OPEN)
      client.send(JSON.stringify(data));
  });
}

function broadcastUserList() {
  const list = [...users.values()].map(u => ({
    id: u.id, username: u.username, avatar: u.avatar,
    color: u.color, room: u.room, status: u.status
  }));
  const msg = JSON.stringify({ type: 'user_list', users: list });
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(msg); });
}

function broadcastRoomList() {
  const list = [...rooms.entries()].map(([name, r]) => ({
    name, description: r.description, createdAt: r.createdAt,
    memberCount: [...users.values()].filter(u => u.room === name).length,
    messageCount: r.messages.length
  }));
  const msg = JSON.stringify({ type: 'room_list', rooms: list });
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(msg); });
}

// ── WebSocket connection ─────────────────────────────────
wss.on('connection', (ws) => {
  ws.id = uuidv4();

  ws.on('message', (raw) => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }

    switch (data.type) {

      // ── Register user ────────────────────────────────
      case 'register': {
        const colors = ['#6366f1','#ec4899','#10b981','#f59e0b','#3b82f6','#8b5cf6','#ef4444','#14b8a6','#f97316'];
        const color  = colors[Math.floor(Math.random() * colors.length)];
        const user   = {
          id: ws.id,
          username: data.username.trim().slice(0, 24),
          avatar:   data.username[0].toUpperCase(),
          color,
          room:     'general',
          status:   'online'
        };
        users.set(ws.id, user);

        // Send welcome
        ws.send(JSON.stringify({ type: 'registered', user, rooms: [...rooms.keys()] }));

        // Send room history
        const room = rooms.get('general');
        ws.send(JSON.stringify({ type: 'history', room: 'general', messages: room.messages.slice(-50) }));

        // Notify others
        broadcastToRoom('general', {
          type: 'system',
          text: `${user.username} joined the chat 👋`,
          timestamp: new Date().toISOString()
        });

        broadcastUserList();
        broadcastRoomList();
        break;
      }

      // ── Send room message ────────────────────────────
      case 'message': {
        const user = users.get(ws.id);
        if (!user) break;

        const msg = {
          id:        uuidv4(),
          type:      'message',
          userId:    user.id,
          username:  user.username,
          avatar:    user.avatar,
          color:     user.color,
          text:      data.text?.slice(0, 2000) || '',
          room:      user.room,
          timestamp: new Date().toISOString(),
          reactions: {},
          file:      data.file || null
        };

        const room = rooms.get(user.room);
        if (room) {
          room.messages.push(msg);
          if (room.messages.length > 200) room.messages.shift();
        }

        // Send to sender too
        ws.send(JSON.stringify({ ...msg, isSelf: true }));
        broadcastToRoom(user.room, msg, ws.id);
        break;
      }

      // ── Join room ────────────────────────────────────
      case 'join_room': {
        const user    = users.get(ws.id);
        if (!user) break;
        const oldRoom = user.room;
        const newRoom = data.room;

        if (!rooms.has(newRoom)) break;

        broadcastToRoom(oldRoom, {
          type: 'system',
          text: `${user.username} left the room`,
          timestamp: new Date().toISOString()
        });

        user.room = newRoom;

        const room = rooms.get(newRoom);
        ws.send(JSON.stringify({ type: 'history', room: newRoom, messages: room.messages.slice(-50) }));

        broadcastToRoom(newRoom, {
          type: 'system',
          text: `${user.username} joined #${newRoom} 👋`,
          timestamp: new Date().toISOString()
        });

        ws.send(JSON.stringify({ type: 'room_joined', room: newRoom }));
        broadcastUserList();
        broadcastRoomList();
        break;
      }

      // ── Create room ──────────────────────────────────
      case 'create_room': {
        const user = users.get(ws.id);
        if (!user) break;
        const name = data.name?.toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,20);
        if (!name || rooms.has(name)) {
          ws.send(JSON.stringify({ type: 'error', text: rooms.has(name) ? 'Room already exists!' : 'Invalid room name' }));
          break;
        }
        rooms.set(name, { name, description: data.description || 'Custom room', createdAt: new Date().toISOString(), messages: [] });
        broadcastRoomList();
        ws.send(JSON.stringify({ type: 'room_created', room: name }));
        break;
      }

      // ── Direct message ───────────────────────────────
      case 'dm': {
        const from = users.get(ws.id);
        if (!from) break;
        const to   = [...users.values()].find(u => u.id === data.toId);
        if (!to) break;

        const key = [from.id, to.id].sort().join('|');
        if (!dmHistory.has(key)) dmHistory.set(key, []);

        const msg = {
          id:        uuidv4(),
          type:      'dm',
          fromId:    from.id,
          fromName:  from.username,
          fromColor: from.color,
          fromAvatar:from.avatar,
          toId:      to.id,
          toName:    to.username,
          text:      data.text?.slice(0, 2000) || '',
          timestamp: new Date().toISOString(),
          file:      data.file || null
        };

        dmHistory.get(key).push(msg);
        ws.send(JSON.stringify({ ...msg, isSelf: true }));
        sendTo(to.id, msg);

        // Notification to recipient
        sendTo(to.id, { type: 'dm_notification', from: from.username, fromId: from.id });
        break;
      }

      // ── Get DM history ───────────────────────────────
      case 'get_dm_history': {
        const me = users.get(ws.id);
        if (!me) break;
        const key = [me.id, data.userId].sort().join('|');
        ws.send(JSON.stringify({
          type: 'dm_history',
          userId: data.userId,
          messages: (dmHistory.get(key) || []).slice(-50)
        }));
        break;
      }

      // ── Typing indicator ─────────────────────────────
      case 'typing': {
        const user = users.get(ws.id);
        if (!user) break;
        const payload = { type: 'typing', userId: user.id, username: user.username, room: user.room, isDM: data.isDM, toId: data.toId };
        if (data.isDM) { sendTo(data.toId, payload); }
        else broadcastToRoom(user.room, payload, ws.id);
        break;
      }

      // ── Reaction ─────────────────────────────────────
      case 'reaction': {
        const user = users.get(ws.id);
        if (!user) break;
        const room = rooms.get(user.room);
        if (!room) break;
        const msg = room.messages.find(m => m.id === data.msgId);
        if (!msg) break;
        if (!msg.reactions[data.emoji]) msg.reactions[data.emoji] = [];
        const idx = msg.reactions[data.emoji].indexOf(user.id);
        if (idx === -1) msg.reactions[data.emoji].push(user.id);
        else msg.reactions[data.emoji].splice(idx, 1);
        broadcastToRoom(user.room, { type: 'reaction_update', msgId: data.msgId, reactions: msg.reactions });
        ws.send(JSON.stringify({ type: 'reaction_update', msgId: data.msgId, reactions: msg.reactions }));
        break;
      }

      // ── Status update ─────────────────────────────────
      case 'status': {
        const user = users.get(ws.id);
        if (!user) break;
        user.status = data.status;
        broadcastUserList();
        break;
      }

      // ── Edit message ──────────────────────────────────
      case 'edit_message': {
        const user = users.get(ws.id);
        if (!user) break;
        const room = rooms.get(user.room);
        if (!room) break;
        const msg = room.messages.find(m => m.id === data.msgId && m.userId === user.id);
        if (!msg) break;
        msg.text    = data.newText.slice(0, 2000);
        msg.edited  = true;
        const payload = { type: 'message_edited', msgId: data.msgId, newText: msg.text };
        broadcastToRoom(user.room, payload);
        ws.send(JSON.stringify(payload));
        break;
      }

      // ── Delete message ────────────────────────────────
      case 'delete_message': {
        const user = users.get(ws.id);
        if (!user) break;
        const room = rooms.get(user.room);
        if (!room) break;
        const idx = room.messages.findIndex(m => m.id === data.msgId && m.userId === user.id);
        if (idx === -1) break;
        room.messages.splice(idx, 1);
        const payload = { type: 'message_deleted', msgId: data.msgId };
        broadcastToRoom(user.room, payload);
        ws.send(JSON.stringify(payload));
        break;
      }
    }
  });

  ws.on('close', () => {
    const user = users.get(ws.id);
    if (user) {
      broadcastToRoom(user.room, {
        type: 'system',
        text: `${user.username} left the chat`,
        timestamp: new Date().toISOString()
      });
      users.delete(ws.id);
      broadcastUserList();
      broadcastRoomList();
    }
  });

  ws.on('error', () => users.delete(ws.id));
});

// ── Start ────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`\n🚀 ChatApp running at http://localhost:${PORT}`);
  console.log(`📡 WebSocket server ready\n`);
});



