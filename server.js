const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_, res) => res.json({ ok: true }));

const rooms = new Map();
const MAX_PLAYERS = 6;
const MIN_PLAYERS = 2;

const CARD_INFO = {
  defuse:  { name: "Gỡ Bom", emoji: "🧯", color: "mint", description: "Vô hiệu hóa một lá Mèo Nổ." },
  skip:    { name: "Nghỉ Ngơi", emoji: "⏭️", color: "blue", description: "Kết thúc lượt mà không cần rút bài." },
  attack:  { name: "Tấn Công", emoji: "⚔️", color: "red", description: "Kết thúc lượt và buộc người kế tiếp đi 2 lượt." },
  reverse: { name: "Đảo Chiều", emoji: "🔄", color: "purple", description: "Đổi chiều chơi." },
  peek:    { name: "Tiên Tri", emoji: "🔮", color: "gold", description: "Xem trước 3 lá trên cùng của bộ bài." },
  shuffle: { name: "Xáo Bài", emoji: "🌪️", color: "orange", description: "Xáo trộn bộ bài rút." },
  steal:   { name: "Móc Túi", emoji: "🧤", color: "pink", description: "Lấy ngẫu nhiên 1 lá từ người chơi khác." },
  cat:     { name: "Mèo Tinh Quái", emoji: "🐱", color: "gray", description: "Hai lá cùng loại có thể dùng để móc túi." },
  bomb:    { name: "Mèo Nổ", emoji: "💣", color: "black", description: "Nếu không có Gỡ Bom, bạn bị loại!" }
};

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function makeDeck(playerCount) {
  const deck = [];
  const add = (type, n) => { for (let i = 0; i < n; i++) deck.push({ id: crypto.randomUUID(), type }); };
  add("skip", 8); add("attack", 6); add("reverse", 6);
  add("peek", 6); add("shuffle", 6); add("steal", 6);
  add("cat", 20);
  add("bomb", playerCount - 1);
  add("defuse", 6);
  return shuffle(deck);
}
function publicRoom(room) {
  return {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    direction: room.direction,
    currentPlayerId: room.currentPlayerId,
    drawCount: room.deck.length,
    players: room.players.map(p => ({
      id: p.id, name: p.name, avatar: p.avatar ?? 0, cardCount: p.hand.length,
      alive: p.alive, connected: p.connected
    })),
    lastMessage: room.lastMessage,
    winnerId: room.winnerId,
    pendingDefuse: room.pendingDefuse ? room.pendingDefuse.playerId : null,
    peekFor: room.peekFor || null,
    peekCards: room.peekCards || null
  };
}
function emitRoom(room) {
  for (const p of room.players) {
    io.to(p.id).emit("room:update", {
      room: publicRoom(room),
      myHand: p.hand.map(c => ({ ...c, ...CARD_INFO[c.type] }))
    });
  }
}
function say(room, message) {
  room.lastMessage = message;
  emitRoom(room);
}
function getPlayer(room, id) { return room.players.find(p => p.id === id); }
function alivePlayers(room) { return room.players.filter(p => p.alive); }
function nextAliveIndex(room, fromIndex, steps = 1) {
  const n = room.players.length;
  let idx = fromIndex;
  for (let s = 0; s < steps; s++) {
    let tries = 0;
    do {
      idx = (idx + room.direction + n) % n;
      tries++;
    } while (!room.players[idx].alive && tries <= n);
  }
  return idx;
}
function setNextTurn(room, fromIndex, steps = 1) {
  const alive = alivePlayers(room);
  if (alive.length <= 1) {
    room.status = "finished";
    room.winnerId = alive[0]?.id || null;
    room.currentPlayerId = room.winnerId;
    return;
  }
  const idx = nextAliveIndex(room, fromIndex, steps);
  room.currentPlayerId = room.players[idx].id;
  room.turnsToTake = 1;
}
function finishIfOne(room) {
  const alive = alivePlayers(room);
  if (alive.length <= 1) {
    room.status = "finished";
    room.winnerId = alive[0]?.id || null;
    room.currentPlayerId = room.winnerId;
    return true;
  }
  return false;
}
function insertBomb(room, position) {
  const bomb = room.pendingDefuse.bomb;
  if (position === "top") room.deck.unshift(bomb);
  else if (position === "bottom") room.deck.push(bomb);
  else room.deck.splice(crypto.randomInt(room.deck.length + 1), 0, bomb);
  room.pendingDefuse = null;
}
function drawCard(room, player) {
  if (!room.deck.length) {
    room.status = "finished";
    room.winnerId = player.id;
    return;
  }
  const card = room.deck.shift();
  if (card.type === "bomb") {
    const defuseIndex = player.hand.findIndex(c => c.type === "defuse");
    if (defuseIndex >= 0) {
      player.hand.splice(defuseIndex, 1);
      room.pendingDefuse = { playerId: player.id, bomb: card };
      room.lastMessage = `${player.name} rút trúng Mèo Nổ và đã dùng Gỡ Bom.`;
      return;
    }
    player.alive = false;
    room.lastMessage = `${player.name} rút trúng Mèo Nổ và bị loại!`;
    if (finishIfOne(room)) return;
    const idx = room.players.findIndex(p => p.id === player.id);
    setNextTurn(room, idx, 1);
    return;
  }
  player.hand.push(card);
  room.lastMessage = `${player.name} đã rút một lá bài.`;
  const idx = room.players.findIndex(p => p.id === player.id);
  if (room.turnsToTake > 1) {
    room.turnsToTake--;
    room.currentPlayerId = player.id;
  } else {
    setNextTurn(room, idx, 1);
  }
}
function requireTurn(room, socket, ack) {
  const p = getPlayer(room, socket.id);
  if (!p || !p.alive) { ack?.({ ok: false, error: "Bạn không ở trong ván chơi." }); return null; }
  if (room.status !== "playing" || room.currentPlayerId !== socket.id) {
    ack?.({ ok: false, error: "Chưa đến lượt của bạn." }); return null;
  }
  if (room.pendingDefuse) { ack?.({ ok: false, error: "Hãy chọn vị trí đặt lại lá Mèo Nổ trước." }); return null; }
  return p;
}
function removeFromHand(player, cardId) {
  const idx = player.hand.findIndex(c => c.id === cardId);
  if (idx < 0) return null;
  return player.hand.splice(idx, 1)[0];
}

io.on("connection", socket => {
  socket.on("room:create", ({ name, avatar }, ack) => {
    name = String(name || "").trim().slice(0, 18);
    if (!name) return ack?.({ ok: false, error: "Hãy nhập nickname." });
    let code;
    do { code = crypto.randomBytes(3).toString("hex").toUpperCase(); } while (rooms.has(code));
    const player = { id: socket.id, name, avatar: Math.max(0, Math.min(7, Number(avatar) || 0)), hand: [], alive: true, connected: true };
    const room = {
      code, hostId: socket.id, players: [player], status: "lobby",
      deck: [], direction: 1, currentPlayerId: null, turnsToTake: 1,
      pendingDefuse: null, lastMessage: `${name} đã tạo phòng.`, winnerId: null
    };
    rooms.set(code, room);
    socket.join(code);
    ack?.({ ok: true, code });
    emitRoom(room);
  });

  socket.on("room:join", ({ code, name, avatar }, ack) => {
    code = String(code || "").trim().toUpperCase();
    name = String(name || "").trim().slice(0, 18);
    const room = rooms.get(code);
    if (!name) return ack?.({ ok: false, error: "Hãy nhập nickname." });
    if (!room) return ack?.({ ok: false, error: "Không tìm thấy phòng." });
    if (room.status !== "lobby") return ack?.({ ok: false, error: "Ván chơi đã bắt đầu." });
    if (room.players.length >= MAX_PLAYERS) return ack?.({ ok: false, error: "Phòng đã đủ 6 người." });
    if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
      return ack?.({ ok: false, error: "Nickname đã được sử dụng trong phòng." });
    room.players.push({ id: socket.id, name, avatar: Math.max(0, Math.min(7, Number(avatar) || 0)), hand: [], alive: true, connected: true });
    socket.join(code);
    ack?.({ ok: true, code });
    room.lastMessage = `${name} đã tham gia phòng.`;
    emitRoom(room);
  });

  socket.on("game:start", (_, ack) => {
    const room = [...rooms.values()].find(r => r.players.some(p => p.id === socket.id));
    if (!room) return ack?.({ ok: false, error: "Không tìm thấy phòng." });
    if (room.hostId !== socket.id) return ack?.({ ok: false, error: "Chỉ chủ phòng mới được bắt đầu." });
    if (room.status !== "lobby") return ack?.({ ok: false, error: "Ván chơi đã bắt đầu." });
    if (room.players.length < MIN_PLAYERS) return ack?.({ ok: false, error: "Cần ít nhất 2 người chơi." });
    room.deck = makeDeck(room.players.length);
    room.players.forEach(p => {
      p.hand = [];
      p.alive = true;
      p.hand.push(room.deck.splice(room.deck.findIndex(c => c.type === "defuse"), 1)[0]);
      for (let i = 0; i < 4; i++) p.hand.push(room.deck.shift());
    });
    room.deck = shuffle(room.deck);
    room.direction = 1;
    room.turnsToTake = 1;
    room.pendingDefuse = null;
    room.winnerId = null;
    room.status = "playing";
    room.currentPlayerId = room.players[0].id;
    room.lastMessage = "Ván chơi bắt đầu! Đến lượt " + room.players[0].name + ".";
    ack?.({ ok: true });
    emitRoom(room);
  });

  socket.on("game:play", ({ cardId, targetId }, ack) => {
    const room = [...rooms.values()].find(r => r.players.some(p => p.id === socket.id));
    if (!room) return ack?.({ ok: false, error: "Không tìm thấy phòng." });
    const player = requireTurn(room, socket, ack);
    if (!player) return;
    const card = player.hand.find(c => c.id === cardId);
    if (!card) return ack?.({ ok: false, error: "Lá bài không hợp lệ." });
    if (!["skip", "attack", "reverse", "peek", "shuffle", "steal", "cat"].includes(card.type))
      return ack?.({ ok: false, error: "Không thể sử dụng lá bài này theo cách đó." });

    const idx = room.players.findIndex(p => p.id === player.id);
    const targets = alivePlayers(room).filter(p => p.id !== player.id);
    if ((card.type === "steal" || card.type === "cat") && (!targetId || !targets.some(p => p.id === targetId)))
      return ack?.({ ok: false, error: "Hãy chọn một người chơi còn trong ván." });

    if (card.type === "cat") {
      const pair = player.hand.filter(c => c.type === "cat");
      if (pair.length < 2) return ack?.({ ok: false, error: "Cần ít nhất 2 lá Mèo Tinh Quái để móc túi." });
      player.hand.splice(player.hand.findIndex(c => c.id === cardId), 1);
      const second = player.hand.findIndex(c => c.type === "cat");
      player.hand.splice(second, 1);
      const target = getPlayer(room, targetId);
      if (target.hand.length) player.hand.push(target.hand.splice(crypto.randomInt(target.hand.length), 1)[0]);
      room.lastMessage = `${player.name} dùng đôi Mèo Tinh Quái để móc túi ${target.name}.`;
    } else {
      removeFromHand(player, cardId);
      if (card.type === "skip") {
        room.lastMessage = `${player.name} dùng Nghỉ Ngơi.`;
        setNextTurn(room, idx, 1);
      } else if (card.type === "attack") {
        room.lastMessage = `${player.name} dùng Tấn Công! Người kế tiếp phải đi 2 lượt.`;
        setNextTurn(room, idx, 1);
        if (room.status === "playing") room.turnsToTake = 2;
      } else if (card.type === "reverse") {
        room.direction *= -1;
        room.lastMessage = `${player.name} đảo chiều chơi.`;
        if (alivePlayers(room).length === 2) setNextTurn(room, idx, 1);
        else setNextTurn(room, idx, 1);
      } else if (card.type === "peek") {
        room.peekFor = player.id;
        room.peekCards = room.deck.slice(0, 3).map(c => ({ ...CARD_INFO[c.type] }));
        room.lastMessage = `${player.name} dùng Tiên Tri để xem 3 lá đầu.`;
      } else if (card.type === "shuffle") {
        room.deck = shuffle(room.deck);
        room.lastMessage = `${player.name} đã xáo trộn bộ bài.`;
      } else if (card.type === "steal") {
        const target = getPlayer(room, targetId);
        if (target.hand.length) player.hand.push(target.hand.splice(crypto.randomInt(target.hand.length), 1)[0]);
        room.lastMessage = `${player.name} dùng Móc Túi lên ${target.name}.`;
      }
    }
    if (card.type === "cat" || card.type === "peek" || card.type === "shuffle" || card.type === "steal") {
      room.peekFor = card.type === "peek" ? player.id : null;
      if (card.type !== "peek") room.peekCards = null;
      room.lastMessage += " Lượt vẫn tiếp tục.";
    }
    ack?.({ ok: true });
    emitRoom(room);
  });

  socket.on("game:draw", (_, ack) => {
    const room = [...rooms.values()].find(r => r.players.some(p => p.id === socket.id));
    if (!room) return ack?.({ ok: false, error: "Không tìm thấy phòng." });
    const player = requireTurn(room, socket, ack);
    if (!player) return;
    drawCard(room, player);
    ack?.({ ok: true });
    emitRoom(room);
  });

  socket.on("game:defuse", ({ position }, ack) => {
    const room = [...rooms.values()].find(r => r.pendingDefuse?.playerId === socket.id);
    if (!room) return ack?.({ ok: false, error: "Không có lượt Gỡ Bom đang chờ." });
    if (!["top", "bottom", "random"].includes(position)) return ack?.({ ok: false, error: "Vị trí không hợp lệ." });
    insertBomb(room, position);
    const idx = room.players.findIndex(p => p.id === socket.id);
    room.lastMessage = `${getPlayer(room, socket.id).name} đã đặt lại Mèo Nổ vào ${position === "top" ? "đầu" : position === "bottom" ? "cuối" : "vị trí ngẫu nhiên"} bộ bài.`;
    setNextTurn(room, idx, 1);
    ack?.({ ok: true });
    emitRoom(room);
  });

  socket.on("room:leave", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));
});

function leaveRoom(socket) {
  for (const [code, room] of rooms) {
    const idx = room.players.findIndex(p => p.id === socket.id);
    if (idx < 0) continue;
    const player = room.players[idx];
    if (room.status === "playing") {
      player.connected = false;
      // A disconnected player remains in the game to avoid silently changing the match.
      room.lastMessage = `${player.name} mất kết nối.`;
      emitRoom(room);
      return;
    }
    room.players.splice(idx, 1);
    if (room.hostId === socket.id) room.hostId = room.players[0]?.id || null;
    if (!room.players.length) rooms.delete(code);
    else { room.lastMessage = `${player.name} đã rời phòng.`; emitRoom(room); }
    return;
  }
}

server.listen(PORT, () => console.log(`Exploding Cats Online running on port ${PORT}`));
