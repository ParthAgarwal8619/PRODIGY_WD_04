// ===== STATE =====


let ws, myUser, currentRoom = 'general', currentDM = null;
let users = [], rooms = [], pendingFile = null;
let typingTimer, lastTypingRoom = null;
let selectedColor = '#6366f1';
let unreadDMs = {};
let editingMsgId = null;

// ===== EMOJIS =====
const EMOJIS = ['😀','😂','🥰','😎','🤔','😮','😢','😡','👍','👎','❤️','🔥','🎉','✅','⚡','🚀','👋','🙏','💯','🤝','😍','🤣','😊','🥳','💪','🎯','🌟','💡','🎵','🍕','☕','🐛','💻','📱','🎮','🌈','🦄','🐱','🐶','🎁'];
const REACTION_EMOJIS = ['👍','❤️','😂','😮','😢','🔥','🎉','✅'];

// ===== WEBSOCKET =====
function connect(username) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.onopen = () => {
    setConnStatus(true);
    ws.send(JSON.stringify({ type: 'register', username }));
  };

  ws.onclose = () => {
    setConnStatus(false);
    showToast('Disconnected. Reconnecting…', 'error');
    setTimeout(() => connect(myUser?.username || username), 3000);
  };

  ws.onerror = () => setConnStatus(false);

  ws.onmessage = (e) => {
    const data = JSON.parse(e.data);
    handleMessage(data);
  };
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function setConnStatus(ok) {
  const dot = document.getElementById('connStatus');
  if (!dot) return;
  const d = dot.querySelector('.conn-dot');
  dot.lastChild.textContent = ok ? ' Connected' : ' Disconnected';
  if (d) d.className = 'conn-dot' + (ok ? '' : ' disconnected');
}

// ===== MESSAGE HANDLER =====
function handleMessage(data) {
  switch (data.type) {

    case 'registered':
      myUser = data.user;
      renderSbMe();
      break;

    case 'user_list':
      users = data.users;
      renderUserList();
      renderDMList();
      renderMemberPanel();
      break;

    case 'room_list':
      rooms = data.rooms;
      renderRoomList();
      break;

    case 'history':
      if (data.room === currentRoom && !currentDM) {
        document.getElementById('messagesList').innerHTML = '';
        data.messages.forEach(m => appendMessage(m));
        scrollToBottom();
      }
      break;

    case 'message':
      if (data.room === currentRoom && !currentDM) {
        appendMessage(data);
        scrollToBottom();
      }
      break;

    case 'system':
      if (!currentDM) appendSystemMsg(data.text);
      break;

    case 'room_joined':
      currentRoom = data.room;
      updateChatHeader();
      break;

    case 'room_created':
      showToast(`Room #${data.room} created!`, 'success');
      closeModal();
      setTimeout(() => joinRoom(data.room), 300);
      break;

    case 'dm':
      if (currentDM === data.fromId || currentDM === data.toId) {
        appendMessage(data);
        scrollToBottom();
      } else if (!data.isSelf) {
        unreadDMs[data.fromId] = (unreadDMs[data.fromId] || 0) + 1;
        renderDMList();
        showToast(`💬 DM from ${data.fromName}: ${data.text.slice(0,40)}`, 'info');
      }
      break;

    case 'dm_history':
      document.getElementById('messagesList').innerHTML = '';
      data.messages.forEach(m => appendMessage(m));
      scrollToBottom();
      break;

    case 'dm_notification':
      if (currentDM !== data.fromId) {
        unreadDMs[data.fromId] = (unreadDMs[data.fromId] || 0) + 1;
        renderDMList();
      }
      break;

    case 'typing':
      handleTypingIndicator(data);
      break;

    case 'reaction_update':
      updateReactions(data.msgId, data.reactions);
      break;

    case 'message_edited':
      updateEditedMessage(data.msgId, data.newText);
      break;

    case 'message_deleted':
      removeMessage(data.msgId);
      break;

    case 'error':
      showToast(data.text, 'error');
      break;
  }
}

// ===== JOIN =====
function joinChat() {
  const input = document.getElementById('usernameInput');
  const name  = input.value.trim();
  const errEl = document.getElementById('joinError');

  if (!name) { errEl.textContent = 'Please enter a username'; return; }
  if (name.length < 2) { errEl.textContent = 'At least 2 characters'; return; }
  if (!/^[a-zA-Z0-9_\- ]+$/.test(name)) { errEl.textContent = 'Letters, numbers, spaces only'; return; }

  errEl.textContent = '';
  document.getElementById('joinScreen').style.display = 'none';
  document.getElementById('mainApp').style.display    = 'flex';
  connect(name);
  initEmojiPicker();
}

// ===== RENDER SIDEBAR ME =====
function renderSbMe() {
  if (!myUser) return;
  document.getElementById('sbMe').innerHTML = `
    <div class="me-avatar" style="background:${myUser.color}">${myUser.avatar}</div>
    <div style="flex:1;min-width:0">
      <div class="me-name">${myUser.username}</div>
      <div class="me-status-wrap">
        <select class="status-select" onchange="updateStatus(this.value)">
          <option value="online">🟢 Online</option>
          <option value="away">🟡 Away</option>
          <option value="busy">🔴 Busy</option>
        </select>
      </div>
    </div>
  `;
}

// ===== RENDER ROOMS =====
function renderRoomList() {
  const list = document.getElementById('roomList');
  list.innerHTML = rooms.map(r => `
    <div class="room-item ${r.name === currentRoom && !currentDM ? 'active' : ''}" onclick="joinRoom('${r.name}')">
      <span class="room-icon">#</span>
      <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.name}</span>
      ${r.memberCount > 0 ? `<span style="font-size:.68rem;color:var(--muted)">${r.memberCount}</span>` : ''}
    </div>
  `).join('');
}

// ===== RENDER DM LIST =====
function renderDMList() {
  const list = document.getElementById('dmList');
  const others = users.filter(u => u.id !== myUser?.id);
  list.innerHTML = others.map(u => {
    const unread = unreadDMs[u.id] || 0;
    const dot = u.status === 'online' ? '#3fb950' : u.status === 'away' ? '#d29922' : '#f85149';
    return `
    <div class="dm-item ${currentDM === u.id ? 'active' : ''}" onclick="openDM('${u.id}')">
      <div class="dm-avatar" style="background:${u.color}">${u.avatar}</div>
      <span style="flex:1">${u.username}</span>
      <span style="width:7px;height:7px;border-radius:50%;background:${dot};flex-shrink:0"></span>
      ${unread ? `<span class="room-badge">${unread}</span>` : ''}
    </div>`;
  }).join('') || '<div style="padding:6px 16px;font-size:.75rem;color:var(--muted)">No other users online</div>';
}

// ===== RENDER USERS =====
function renderUserList() {
  document.getElementById('onlineCount').textContent = users.filter(u => u.status==='online').length;
  const list = document.getElementById('userList');
  list.innerHTML = users.map(u => {
    const dot = u.status==='online' ? '#3fb950' : u.status==='away' ? '#d29922' : '#f85149';
    return `
    <div class="user-item" onclick="openDM('${u.id}')">
      <div class="dm-avatar" style="background:${u.color};width:22px;height:22px;font-size:.65rem">${u.avatar}</div>
      <span class="u-name" style="flex:1">${u.username}${u.id===myUser?.id?' (you)':''}</span>
      <div class="user-dot" style="background:${dot}"></div>
    </div>`;
  }).join('');
}

function renderMemberPanel() {
  const panel = document.getElementById('memberList');
  const roomUsers = users.filter(u => u.room === currentRoom);
  panel.innerHTML = roomUsers.map(u => `
    <div class="mini-row" style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border)">
      <div style="width:30px;height:30px;border-radius:50%;background:${u.color};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:.75rem">${u.avatar}</div>
      <span style="font-size:.83rem">${u.username}</span>
    </div>
  `).join('');
}

// ===== JOIN ROOM =====
function joinRoom(room) {
  if (room === currentRoom && !currentDM) return;
  currentDM = null;
  editingMsgId = null;
  document.getElementById('messagesList').innerHTML = '';
  send({ type: 'join_room', room });
  currentRoom = room;
  updateChatHeader();
  renderRoomList();
  renderDMList();
  closeSidebarMobile();
}

// ===== OPEN DM =====
function openDM(userId) {
  if (userId === myUser?.id) return;
  const user = users.find(u => u.id === userId);
  if (!user) return;
  currentDM = userId;
  editingMsgId = null;
  document.getElementById('messagesList').innerHTML = '';
  delete unreadDMs[userId];
  renderDMList();

  // Update header
  document.getElementById('chIcon').textContent = '👤';
  document.getElementById('chTitle').textContent = user.username;
  document.getElementById('chSub').textContent   = `Direct message · ${user.status}`;
  document.getElementById('msgInput').placeholder = `Message ${user.username}…`;

  send({ type: 'get_dm_history', userId });
  renderRoomList();
  closeSidebarMobile();
}

// ===== UPDATE CHAT HEADER =====
function updateChatHeader() {
  const room = rooms.find(r => r.name === currentRoom);
  document.getElementById('chIcon').textContent = '#';
  document.getElementById('chTitle').textContent = currentRoom;
  document.getElementById('chSub').textContent   = room?.description || '';
  document.getElementById('msgInput').placeholder = `Message #${currentRoom}…`;
  renderRoomList();
  renderMemberPanel();
}

// ===== APPEND MESSAGE =====
let lastMsgUserId = null, lastMsgDate = null;

function appendMessage(data) {
  const list = document.getElementById('messagesList');

  if (data.type === 'system') { appendSystemMsg(data.text); return; }

  const isSelf    = data.isSelf || data.userId === myUser?.id || data.fromId === myUser?.id;
  const userId    = data.userId || data.fromId;
  const username  = data.username || data.fromName;
  const color     = data.color   || data.fromColor || '#6366f1';
  const avatar    = data.avatar  || data.fromAvatar || username?.[0]?.toUpperCase();
  const msgDate   = new Date(data.timestamp).toDateString();
  const compact   = lastMsgUserId === userId && lastMsgDate === msgDate;

  if (msgDate !== lastMsgDate) {
    list.innerHTML += `<div class="date-divider">${msgDate}</div>`;
    lastMsgDate = msgDate;
  }

  lastMsgUserId = userId;

  const fileHtml = buildFileHtml(data.file);
  const text     = data.text ? parseMarkdown(escapeHtml(data.text)) : '';
  const timeStr  = new Date(data.timestamp).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });
  const isDM     = data.type === 'dm';

  const actionsHtml = `
    <div class="msg-actions" id="acts-${data.id}">
      ${REACTION_EMOJIS.map(e => `<button class="ma-btn" onclick="sendReaction('${data.id}','${e}')">${e}</button>`).join('')}
      ${isSelf ? `<button class="ma-btn" onclick="startEdit('${data.id}',this)" title="Edit">✏️</button>` : ''}
      ${isSelf ? `<button class="ma-btn" onclick="deleteMsg('${data.id}')" title="Delete">🗑️</button>` : ''}
    </div>
  `;

  list.innerHTML += `
    <div class="msg-group ${isSelf?'self-group':''} ${compact&&!isDM?'compact':''}" id="msg-${data.id}">
      <div class="msg-avatar" style="background:${color}" onclick="openUserProfile('${userId}')">${avatar}</div>
      <div class="msg-content">
        ${!compact || isDM ? `<div class="msg-meta">
          <span class="msg-name" style="color:${color}" onclick="openUserProfile('${userId}')">${username}</span>
          <span class="msg-time">${timeStr}</span>
        </div>` : ''}
        <div class="msg-bubble ${isDM?'dm-bubble':''}" style="position:relative">
          ${actionsHtml}
          <div class="msg-text" id="text-${data.id}">${text}</div>
          ${fileHtml}
          ${data.edited ? '<div class="msg-edited">(edited)</div>' : ''}
        </div>
        <div class="msg-reactions" id="reactions-${data.id}"></div>
      </div>
    </div>
  `;

  if (data.reactions) updateReactions(data.id, data.reactions);
}

function buildFileHtml(file) {
  if (!file) return '';
  if (file.mimetype?.startsWith('image/')) {
    return `<div class="msg-file"><img src="${file.url}" alt="${file.filename}" onclick="openLightbox('${file.url}')" loading="lazy"/></div>`;
  }
  const icon = file.mimetype?.startsWith('video/') ? '🎥' : file.mimetype?.includes('pdf') ? '📄' : '📁';
  return `<div class="msg-file"><a class="file-link" href="${file.url}" target="_blank" download="${file.filename}">${icon} ${file.filename} <span style="margin-left:auto;color:var(--muted)">${formatBytes(file.size)}</span></a></div>`;
}

function appendSystemMsg(text) {
  document.getElementById('messagesList').innerHTML += `<div class="sys-msg"><span>${escapeHtml(text)}</span></div>`;
  lastMsgUserId = null;
}

// ===== SEND MESSAGE =====
function sendMessage() {
  const input = document.getElementById('msgInput');
  const text  = input.value.trim();
  if (!text && !pendingFile) return;

  if (editingMsgId) { commitEdit(); return; }

  const payload = { text, file: pendingFile };

  if (currentDM) {
    payload.type = 'dm';
    payload.toId = currentDM;
  } else {
    payload.type = 'message';
  }

  send(payload);
  input.value  = '';
  pendingFile  = null;
  input.style.height = 'auto';
  clearFilePreview();
  stopTyping();
}

function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  if (e.key === 'Escape' && editingMsgId) { cancelEdit(); }
}

function handleInput() {
  const ta = document.getElementById('msgInput');
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
  sendTyping();
}

// ===== TYPING =====
function sendTyping() {
  if (lastTypingRoom === (currentDM || currentRoom)) return;
  lastTypingRoom = currentDM || currentRoom;
  send({ type:'typing', isDM:!!currentDM, toId:currentDM });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 2000);
}

function stopTyping() { lastTypingRoom = null; }

let typingUsers = {};
function handleTypingIndicator(data) {
  if (data.userId === myUser?.id) return;
  typingUsers[data.userId] = data.username;
  renderTyping();
  setTimeout(() => { delete typingUsers[data.userId]; renderTyping(); }, 2500);
}
function renderTyping() {
  const names = Object.values(typingUsers);
  const el    = document.getElementById('typingIndicator');
  if (!names.length) { el.innerHTML = ''; return; }
  el.innerHTML = `${names.join(', ')} ${names.length===1?'is':'are'} typing <span class="typing-dots"><span></span><span></span><span></span></span>`;
}

// ===== REACTIONS =====
function sendReaction(msgId, emoji) { send({ type:'reaction', msgId, emoji }); }
function updateReactions(msgId, reactions) {
  const el = document.getElementById(`reactions-${msgId}`);
  if (!el) return;
  el.innerHTML = Object.entries(reactions).filter(([,users])=>users.length>0).map(([emoji,users])=>`
    <span class="reaction-chip ${users.includes(myUser?.id)?'mine':''}" onclick="sendReaction('${msgId}','${emoji}')">
      ${emoji} ${users.length}
    </span>
  `).join('');
}

// ===== EDIT / DELETE =====
function startEdit(msgId, btn) {
  const textEl = document.getElementById(`text-${msgId}`);
  if (!textEl) return;
  editingMsgId = msgId;
  const input = document.getElementById('msgInput');
  input.value = textEl.innerText;
  input.focus();
  input.style.borderColor = 'var(--warn)';
  input.placeholder = '✏️ Editing message… (Enter to save, Esc to cancel)';
}

function commitEdit() {
  const text = document.getElementById('msgInput').value.trim();
  if (text) send({ type:'edit_message', msgId:editingMsgId, newText:text });
  cancelEdit();
}

function cancelEdit() {
  editingMsgId = null;
  const input = document.getElementById('msgInput');
  input.value = '';
  input.style.borderColor = '';
  input.placeholder = `Message #${currentRoom}…`;
}

function updateEditedMessage(msgId, newText) {
  const el = document.getElementById(`text-${msgId}`);
  if (el) el.innerHTML = parseMarkdown(escapeHtml(newText));
  const bubble = el?.closest('.msg-bubble');
  if (bubble && !bubble.querySelector('.msg-edited')) {
    bubble.insertAdjacentHTML('beforeend','<div class="msg-edited">(edited)</div>');
  }
}

function deleteMsg(msgId) {
  if (!confirm('Delete this message?')) return;
  send({ type:'delete_message', msgId });
}

function removeMessage(msgId) {
  const el = document.getElementById(`msg-${msgId}`);
  if (el) el.remove();
}

// ===== FILE UPLOAD =====
async function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 10*1024*1024) { showToast('File too large (max 10MB)', 'error'); return; }

  showToast('Uploading…', 'info');
  const fd = new FormData();
  fd.append('file', file);

  try {
    const res  = await fetch('/upload', { method:'POST', body:fd });
    const data = await res.json();
    if (data.error) { showToast(data.error, 'error'); return; }
    pendingFile = data;
    showFilePreview(data);
    showToast('File ready to send!', 'success');
  } catch { showToast('Upload failed', 'error'); }

  e.target.value = '';
}

function showFilePreview(file) {
  clearFilePreview();
  const wrap = document.querySelector('.input-area');
  const div  = document.createElement('div');
  div.className = 'file-preview';
  div.id = 'filePreview';
  div.innerHTML = `📎 ${file.filename} <span style="color:var(--muted)">${formatBytes(file.size)}</span> <button onclick="clearFilePreview()">✕</button>`;
  wrap.insertBefore(div, wrap.querySelector('.input-toolbar'));
}

function clearFilePreview() {
  pendingFile = null;
  const prev = document.getElementById('filePreview');
  if (prev) prev.remove();
}

// ===== ROOMS =====
function openCreateRoom() { document.getElementById('createRoomModal').style.display='flex'; }
function closeModal() { document.querySelectorAll('.modal-overlay').forEach(m=>m.style.display='none'); }

function createRoom() {
  const name = document.getElementById('newRoomName').value.trim().toLowerCase();
  const desc = document.getElementById('newRoomDesc').value.trim();
  const err  = document.getElementById('roomError');
  if (!name) { err.textContent='Room name required'; return; }
  if (!/^[a-z0-9-]+$/.test(name)) { err.textContent='Only lowercase letters, numbers, hyphens'; return; }
  err.textContent = '';
  send({ type:'create_room', name, description:desc });
}

// ===== USER PROFILE =====
function openUserProfile(userId) {
  const u = users.find(x=>x.id===userId);
  if (!u) return;
  const dot = u.status==='online' ? '#3fb950' : u.status==='away' ? '#d29922' : '#f85149';
  document.getElementById('userProfileContent').innerHTML = `
    <div style="padding:20px;text-align:center">
      <div style="width:64px;height:64px;border-radius:50%;background:${u.color};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:1.6rem;margin:0 auto 12px">${u.avatar}</div>
      <h3>${u.username}</h3>
      <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 0;font-size:.82rem;color:var(--muted)">
        <span style="width:8px;height:8px;border-radius:50%;background:${dot};display:inline-block"></span>${u.status}
      </div>
      <div style="font-size:.8rem;color:var(--muted);margin-bottom:16px">Currently in #${u.room}</div>
      ${u.id !== myUser?.id ? `<button class="btn-primary" onclick="openDM('${u.id}');document.getElementById('userProfileModal').style.display='none'">💬 Send DM</button>` : ''}
    </div>
  `;
  document.getElementById('userProfileModal').style.display='flex';
}

// ===== STATUS =====
function updateStatus(status) { send({ type:'status', status }); }

// ===== EMOJI PICKER =====
function initEmojiPicker() {
  document.getElementById('epGrid').innerHTML = EMOJIS.map(e =>
    `<span onclick="insertEmoji('${e}')">${e}</span>`
  ).join('');
}
function toggleEmojiPicker() {
  const p = document.getElementById('emojiPicker');
  p.style.display = p.style.display==='none' ? 'block' : 'none';
}
function insertEmoji(e) {
  const inp = document.getElementById('msgInput');
  const pos = inp.selectionStart;
  inp.value = inp.value.slice(0,pos) + e + inp.value.slice(pos);
  inp.focus();
  inp.setSelectionRange(pos+e.length, pos+e.length);
  document.getElementById('emojiPicker').style.display='none';
}

// ===== MARKDOWN FORMAT =====
function insertMarkdown(mark) {
  const ta  = document.getElementById('msgInput');
  const s   = ta.selectionStart, end = ta.selectionEnd;
  const sel = ta.value.slice(s, end);
  ta.value  = ta.value.slice(0,s) + mark + sel + mark + ta.value.slice(end);
  ta.focus();
  ta.setSelectionRange(s+mark.length, s+mark.length+sel.length);
}

function parseMarkdown(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/_(.*?)_/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br/>');
}

// ===== SEARCH =====
function toggleSearch() {
  const bar = document.getElementById('searchBar');
  bar.style.display = bar.style.display==='none' ? 'flex' : 'none';
  if (bar.style.display==='flex') document.getElementById('searchInput').focus();
  else { document.getElementById('searchInput').value=''; searchMessages(); }
}
function searchMessages() {
  const q    = document.getElementById('searchInput').value.toLowerCase();
  const msgs = document.querySelectorAll('.msg-bubble');
  msgs.forEach(m => {
    const row = m.closest('.msg-group');
    if (row) row.style.display = !q || m.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
}

// ===== MISC =====
function toggleTheme() {
  const body = document.body;
  const isDark = body.getAttribute('data-theme')==='dark';
  body.setAttribute('data-theme', isDark?'light':'dark');
  document.getElementById('themeToggle').textContent = isDark ? '🌙' : '☀️';
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}
function closeSidebarMobile() {
  if (window.innerWidth < 768) document.getElementById('sidebar').classList.remove('open');
}
function toggleMemberList() {
  const p = document.getElementById('memberPanel');
  p.style.display = p.style.display==='none'||!p.style.display ? 'block' : 'none';
}

function scrollToBottom() {
  const wrap = document.getElementById('messagesWrap');
  setTimeout(() => wrap.scrollTop = wrap.scrollHeight, 50);
}

function openLightbox(url) {
  document.getElementById('lightboxImg').src = url;
  document.getElementById('lightbox').style.display = 'flex';
}

function showToast(msg, type='info') {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  document.getElementById('toastWrap').appendChild(t);
  setTimeout(()=>t.classList.add('show'),10);
  setTimeout(()=>{ t.classList.remove('show'); setTimeout(()=>t.remove(),300); },3500);
}

function escapeHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function formatBytes(b) {
  if (!b) return '';
  if (b<1024) return b+'B';
  if (b<1048576) return (b/1024).toFixed(1)+'KB';
  return (b/1048576).toFixed(1)+'MB';
}

// Username char counter
document.getElementById('usernameInput')?.addEventListener('input', function() {
  document.getElementById('charCount').textContent = this.value.length;
});
document.getElementById('usernameInput')?.addEventListener('keydown', e => {
  if (e.key==='Enter') joinChat();
});

// Color picker
document.querySelectorAll('.cp-dot').forEach(dot => {
  dot.addEventListener('click', function() {
    document.querySelectorAll('.cp-dot').forEach(d=>d.classList.remove('active'));
    this.classList.add('active');
    selectedColor = this.dataset.color;
  });
});

// Close emoji picker on outside click
document.addEventListener('click', e => {
  if (!e.target.closest('.emoji-picker') && !e.target.closest('.emoji-btn'))
    document.getElementById('emojiPicker').style.display='none';
});

// Close modals on overlay click
document.querySelectorAll('.modal-overlay').forEach(el => {
  el.addEventListener('click', e => { if(e.target===el) el.style.display='none'; });
});

