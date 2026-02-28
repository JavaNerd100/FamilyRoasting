const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
function randomFromAlphabet(alphabet, size) {
  let out = "";
  for (let i = 0; i < size; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}
const makeRoomCode = () => randomFromAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);

const app = express();
app.use(express.static("public"));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const rooms = new Map();
const clientSessionToSocket = new Map();
const socketToClientMeta = new Map();

const defaultQuestions = [
  "Who takes the longest time to get ready?",
  "Who eats others' snacks?",
  "Who sleeps first at weddings?",
  "Who forgets everything?",
  "Who is always late but still stylish?",
  "Who laughs at their own jokes the most?",
  "Who starts dancing first at parties?",
  "Who takes the most selfies?",
  "Who gives the best family advice?"
];

function safeSend(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getRoomSnapshot(room, viewerPlayerId) {
  const players = room.players.map((p) => ({
    id: p.id,
    name: p.name,
    isHost: p.isHost
  }));

  const votesSummary = {};
  for (const optionId of room.currentOptions || []) {
    votesSummary[optionId] = room.votes.filter((v) => v.targetPlayerId === optionId).length;
  }

  const didVote = !!room.votes.find((v) => v.playerId === viewerPlayerId);
  const myVote = room.votes.find((v) => v.playerId === viewerPlayerId)?.targetPlayerId || null;

  return {
    mePlayerId: viewerPlayerId,
    roomCode: room.code,
    shareLink: room.shareLink,
    players,
    mode: room.mode,
    gameStarted: room.gameStarted,
    phase: room.phase,
    questionIndex: room.questionIndex,
    questionTotal: room.questionQueue.length,
    currentQuestion: room.currentQuestion,
    currentOptions: room.currentOptions,
    votesCount: room.votes.length,
    didVote,
    myVote,
    revealData: room.phase === "reveal" ? votesSummary : null,
    title: room.revealTitle,
    reactions: room.reactions.slice(-12),
    countdownEndsAt: room.countdownEndsAt
  };
}

function connectedVoterCount(room) {
  let count = 0;
  for (const p of room.players) {
    const ws = clientSessionToSocket.get(p.sessionId);
    if (ws && ws.readyState === ws.OPEN) count += 1;
  }
  return count;
}

function broadcastRoom(room, type = "room:update") {
  for (const p of room.players) {
    const ws = clientSessionToSocket.get(p.sessionId);
    if (!ws) continue;
    safeSend(ws, {
      type,
      payload: getRoomSnapshot(room, p.id)
    });
  }
}

function ensureRoom(code) {
  return rooms.get(code.toUpperCase()) || null;
}

function computeFunnyTitle(winnerName) {
  const titles = [
    "Getting Ready Champion",
    "Family Legend of Chaos",
    "Ultimate Snack Detector",
    "Certified Drama Icon",
    "Most Wanted by Cousins",
    "Household Meme Star"
  ];
  const chosen = titles[Math.floor(Math.random() * titles.length)];
  return `👑 ${winnerName} - ${chosen}`;
}

function startQuestion(room, index) {
  room.questionIndex = index;
  room.currentQuestion = room.questionQueue[index] || null;
  room.currentOptions = room.players.map((p) => p.id);
  room.votes = [];
  room.revealTitle = null;
  room.phase = "voting";

  if (room.mode === "rapid") {
    room.countdownEndsAt = Date.now() + 15000;
    if (room.timer) clearTimeout(room.timer);
    room.timer = setTimeout(() => {
      if (room.phase === "voting") {
        revealResults(room.code);
      }
    }, 15000);
  } else {
    room.countdownEndsAt = null;
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
  }
}

function revealResults(roomCode) {
  const room = ensureRoom(roomCode);
  if (!room || room.phase !== "voting") return;

  room.phase = "reveal";
  room.countdownEndsAt = null;
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }

  const tally = new Map();
  for (const optionId of room.currentOptions) tally.set(optionId, 0);
  for (const vote of room.votes) {
    tally.set(vote.targetPlayerId, (tally.get(vote.targetPlayerId) || 0) + 1);
  }
  let winnerId = room.currentOptions[0] || null;
  for (const [id, count] of tally.entries()) {
    if (count > (tally.get(winnerId) || -1)) winnerId = id;
  }
  const winnerName = room.players.find((p) => p.id === winnerId)?.name || "No One";
  room.revealTitle = computeFunnyTitle(winnerName);
  broadcastRoom(room, "room:reveal");
}

function nextRound(roomCode) {
  const room = ensureRoom(roomCode);
  if (!room) return;
  const nextIndex = room.questionIndex + 1;
  if (nextIndex >= room.questionQueue.length) {
    room.phase = "ended";
    room.currentQuestion = null;
    room.currentOptions = [];
    room.votes = [];
    room.countdownEndsAt = null;
    broadcastRoom(room, "room:ended");
    return;
  }
  startQuestion(room, nextIndex);
  broadcastRoom(room, "room:update");
}

function sanitizeName(name) {
  return String(name || "")
    .trim()
    .slice(0, 20)
    .replace(/[<>]/g, "");
}

function randomPlayerId() {
  return randomFromAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 10);
}

function buildQuestionQueue(mode, customQuestions) {
  if (mode === "custom") {
    const q = (customQuestions || [])
      .map((x) => String(x).trim())
      .filter(Boolean)
      .slice(0, 20);
    if (q.length > 0) return q;
  }
  if (mode === "rapid") return defaultQuestions.slice(0, 5);
  return defaultQuestions.slice(0, 10);
}

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      safeSend(ws, { type: "error", payload: { message: "Invalid JSON message." } });
      return;
    }

    const { type, payload = {} } = data;

    if (type === "room:create") {
      const hostName = sanitizeName(payload.name);
      if (!hostName) {
        safeSend(ws, { type: "error", payload: { message: "Please enter your name first." } });
        return;
      }
      const roomCode = makeRoomCode();
      const sessionId = payload.sessionId || randomPlayerId();
      const hostPlayerId = randomPlayerId();
      const room = {
        code: roomCode,
        shareLink: `${payload.origin || ""}/?room=${roomCode}`,
        players: [{ id: hostPlayerId, name: hostName, isHost: true, sessionId }],
        mode: "classic",
        questionQueue: [],
        questionIndex: -1,
        currentQuestion: null,
        currentOptions: [],
        votes: [],
        reactions: [],
        revealTitle: null,
        gameStarted: false,
        phase: "lobby",
        countdownEndsAt: null,
        timer: null
      };
      rooms.set(roomCode, room);
      clientSessionToSocket.set(sessionId, ws);
      socketToClientMeta.set(ws, { roomCode, playerId: hostPlayerId, sessionId });
      safeSend(ws, {
        type: "room:joined",
        payload: getRoomSnapshot(room, hostPlayerId)
      });
      return;
    }

    if (type === "room:join") {
      const room = ensureRoom(payload.roomCode || "");
      if (!room) {
        safeSend(ws, { type: "error", payload: { message: "Room not found." } });
        return;
      }
      const name = sanitizeName(payload.name);
      if (!name) {
        safeSend(ws, { type: "error", payload: { message: "Please enter your name first." } });
        return;
      }
      const sessionId = payload.sessionId || randomPlayerId();
      let player = room.players.find((p) => p.sessionId === sessionId);

      if (!player) {
        const byName = room.players.find(
          (p) => !clientSessionToSocket.get(p.sessionId) && p.name.toLowerCase().replace(" (offline)", "") === name.toLowerCase()
        );
        if (byName) {
          byName.sessionId = sessionId;
          byName.name = name;
          player = byName;
        }
      }

      if (!player) {
        player = {
          id: randomPlayerId(),
          name,
          isHost: false,
          sessionId
        };
        room.players.push(player);
      } else {
        player.name = name || player.name;
      }

      clientSessionToSocket.set(sessionId, ws);
      socketToClientMeta.set(ws, { roomCode: room.code, playerId: player.id, sessionId });
      safeSend(ws, { type: "room:joined", payload: getRoomSnapshot(room, player.id) });
      broadcastRoom(room, "room:update");
      return;
    }

    const meta = socketToClientMeta.get(ws);
    if (!meta) return;
    const room = ensureRoom(meta.roomCode);
    if (!room) return;
    const me = room.players.find((p) => p.id === meta.playerId);
    if (!me) return;

    if (type === "player:rename") {
      const newName = sanitizeName(payload.name);
      if (!newName) return;
      me.name = newName;
      broadcastRoom(room, "room:update");
      return;
    }

    if (type === "host:set-mode") {
      if (!me.isHost || room.gameStarted) return;
      if (!["classic", "rapid", "custom"].includes(payload.mode)) return;
      room.mode = payload.mode;
      broadcastRoom(room, "room:update");
      return;
    }

    if (type === "host:start-game") {
      if (!me.isHost || room.gameStarted) return;
      room.mode = payload.mode || room.mode;
      room.questionQueue = buildQuestionQueue(room.mode, payload.customQuestions);
      room.gameStarted = true;
      startQuestion(room, 0);
      broadcastRoom(room, "room:update");
      return;
    }

    if (type === "vote:cast") {
      if (room.phase !== "voting") return;
      const targetId = payload.targetPlayerId;
      if (!room.currentOptions.includes(targetId)) return;

      room.votes = room.votes.filter((v) => v.playerId !== me.id);
      room.votes.push({ playerId: me.id, targetPlayerId: targetId });
      broadcastRoom(room, "room:update");

      if (room.votes.length >= connectedVoterCount(room)) {
        revealResults(room.code);
      }
      return;
    }

    if (type === "host:reveal-now") {
      if (!me.isHost) return;
      revealResults(room.code);
      return;
    }

    if (type === "host:next-round") {
      if (!me.isHost) return;
      nextRound(room.code);
      return;
    }

    if (type === "reaction:send") {
      const emoji = String(payload.emoji || "").trim().slice(0, 4);
      if (!emoji) return;
      room.reactions.push({ emoji, by: me.name, at: Date.now() });
      if (room.reactions.length > 40) room.reactions.shift();
      broadcastRoom(room, "room:update");
      return;
    }
  });

  ws.on("close", () => {
    const meta = socketToClientMeta.get(ws);
    if (!meta) return;
    socketToClientMeta.delete(ws);
    clientSessionToSocket.delete(meta.sessionId);

    const room = ensureRoom(meta.roomCode);
    if (!room) return;

    const disconnected = room.players.find((p) => p.id === meta.playerId);
    if (disconnected && !disconnected.isHost) {
      disconnected.name = `${disconnected.name.replace(" (offline)", "")} (offline)`;
    }
    broadcastRoom(room, "room:update");
  });
});

server.listen(PORT, () => {
  console.log(`Who In Our Family running at http://localhost:${PORT}`);
});
