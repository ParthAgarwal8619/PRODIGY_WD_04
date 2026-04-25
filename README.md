# 💬 ChatWave – Real-Time Chat Application

## Features
- ✅ WebSocket-powered real-time messaging
- ✅ User accounts (username + color avatar)
- ✅ Multiple chat rooms (join/create)
- ✅ Private Direct Messages (DM)
- ✅ Chat history (last 50 messages per room)
- ✅ Typing indicators (real-time)
- ✅ Message reactions (emoji)
- ✅ Edit & Delete messages
- ✅ File/Image sharing (upload & preview)
- ✅ User presence indicators (Online/Away/Busy)
- ✅ Message search
- ✅ Dark/Light theme
- ✅ Markdown formatting (bold, italic, code)
- ✅ Notifications for DMs
- ✅ Mobile responsive

---

## 🚀 How to Run

### Step 1 – Install Node.js
Download from: https://nodejs.org (LTS version)

### Step 2 – Install dependencies
Open terminal in this folder and run:
```
npm install
```

### Step 3 – Start the server
```
npm start
```

### Step 4 – Open in browser
Go to: http://localhost:3000

---

## 💡 Multiple Users Testing
Open multiple browser tabs or different browsers → each is a separate user!

## Development mode (auto-restart)
```
npm run dev
```

## Project Structure
```
chatapp/
├── server/
│   └── index.js        ← Node.js + WebSocket server
├── public/
│   ├── index.html      ← Main HTML
│   ├── css/style.css   ← Styles
│   ├── js/app.js       ← Client JS
│   └── uploads/        ← Uploaded files (auto-created)
└── package.json
```
