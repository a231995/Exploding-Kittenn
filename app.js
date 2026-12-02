const socket = io();
const $ = id => document.getElementById(id);
let myRoom = null, myHand = [], myName = "", pendingAction = null, selectedCard = null;
let pendingRoomAction = null;
let myAvatar = Number(localStorage.getItem("catsAvatar") || 0);
let previousHandIds = new Set();
let lastRoomMessage = "";
let activityLog = [];
let audioContext = null;
let soundEnabled = true;
const avatarNames = ["Mướp vui vẻ", "Mun lấp lánh", "Đầu bếp Cam", "Bông Nơ Hồng", "Ninja Xám", "Mèo Tri Thức", "Thuyền Trưởng", "Phi Hành Gia"];
function playSound(kind) {
  if (!soundEnabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioContext ||= new Ctx();
    if (audioContext.state === "suspended") audioContext.resume();
    const now = audioContext.currentTime;
    const presets = {
      draw: [[520, 760, .12, "triangle"], [760, 980, .10, "sine"]],
      card: [[420, 660, .10, "sine"], [660, 880, .08, "triangle"]],
      bomb: [[150, 48, .42, "sawtooth"], [90, 35, .5, "triangle"]],
      win: [[523, 659, .13, "sine"], [659, 784, .13, "sine"], [784, 1046, .22, "triangle"]]
    };
    (presets[kind] || presets.card).forEach(([from,to,duration,type],i)=>{
      const osc=audioContext.createOscillator(), gain=audioContext.createGain();
      osc.type=type; osc.frequency.setValueAtTime(from,now+i*.085);
      osc.frequency.exponentialRampToValueAtTime(Math.max(25,to),now+i*.085+duration);
      gain.gain.setValueAtTime(.0001,now+i*.085); gain.gain.exponentialRampToValueAtTime(kind==="bomb"?.22:.09,now+i*.085+.015);
      gain.gain.exponentialRampToValueAtTime(.0001,now+i*.085+duration);
      osc.connect(gain); gain.connect(audioContext.destination); osc.start(now+i*.085); osc.stop(now+i*.085+duration+.02);
    });
  } catch (_) {}
}
function showExplosion() {
  const overlay=$("explosionOverlay");
  overlay.classList.remove("hidden","boom"); void overlay.offsetWidth; overlay.classList.add("boom");
  document.body.classList.add("screen-shake");
  playSound("bomb");
  setTimeout(()=>{overlay.classList.add("hidden");document.body.classList.remove("screen-shake")},1450);
}
function cardIllustration(type) {
  const artMap = { bomb: "bomb", defuse: "defuse", attack: "attack", peek: "peek", skip: "skip", reverse: "reverse", shuffle: "shuffle", steal: "steal", cat: "steal" };
  const art = artMap[type] || "shuffle";
  return `<img src="/cards/${art}.webp" alt="Minh họa ${art}" loading="lazy" draggable="false">`;
}
function triggerTableEffect(kind, label) {
  const host = document.querySelector("#game .center-play");
  if (!host) return;
  host.querySelectorAll(".table-fx").forEach(el => el.remove());
  const icons = { draw: "🃏", attack: "⚡", skip: "💨", reverse: "🔄", peek: "🔮", shuffle: "🌪️", steal: "🐾", defuse: "🧯", bomb: "💥", win: "👑" };
  const fx = document.createElement("div");
  fx.className = `table-fx fx-${kind}`;
  fx.innerHTML = `<span>${icons[kind] || "✨"}</span><b>${esc(label || "")}</b>`;
  host.appendChild(fx);
  setTimeout(() => fx.remove(), 1150);
}
function animatePlayerAction(message, room) {
  if (/rút trúng Mèo Nổ/i.test(message)) { triggerTableEffect("bomb", "MÈO NỔ!"); return; }
  const patterns = [
    [/đã rút một lá bài/i, "draw", "RÚT BÀI"], [/dùng Gỡ Bom/i, "defuse", "GỠ BOM"],
    [/Tấn Công/i, "attack", "TẤN CÔNG"], [/Nghỉ Ngơi/i, "skip", "BỎ LƯỢT"],
    [/đảo chiều/i, "reverse", "ĐẢO CHIỀU"], [/Tiên Tri/i, "peek", "NHÌN TRƯỚC"],
    [/xáo trộn/i, "shuffle", "XÁO BÀI"], [/Móc Túi|Mèo Tinh Quái/i, "steal", "MÓC TÚI"],
    [/chiến thắng/i, "win", "CHIẾN THẮNG"]
  ];
  const found = patterns.find(([re]) => re.test(message));
  if (!found) return;
  triggerTableEffect(found[1], found[2]);
  const player = room.players.find(p => message.startsWith(p.name));
  if (player && player.id !== socket.id) {
    const node = [...document.querySelectorAll(".opponent")].find(el => el.textContent.includes(player.name));
    if (node) { node.classList.add("action-pop"); setTimeout(() => node.classList.remove("action-pop"), 850); }
  }
}

function avatarMarkup(index, extra="") {
  const safe = Math.max(0, Math.min(7, Number(index) || 0));
  return `<div class="avatar avatar-art ${extra}" style="--avatar:url('/avatars/cat-${safe}.webp')" title="${avatarNames[safe]}"></div>`;
}
function renderAvatarPicker() {
  $("avatarPicker").innerHTML = avatarNames.map((name,i)=>`<button type="button" class="avatar-choice ${i===myAvatar?"active":""}" data-avatar="${i}" aria-label="${name}"><span style="--avatar:url('/avatars/cat-${i}.webp')"></span><small>${name}</small></button>`).join("");
  $("avatarPicker").querySelectorAll(".avatar-choice").forEach(b=>b.onclick=()=>{
    myAvatar=Number(b.dataset.avatar); localStorage.setItem("catsAvatar",String(myAvatar)); renderAvatarPicker();
  });
}

const screens = ["home","lobby","game","finished"];
function showScreen(id) { screens.forEach(s => $(s).classList.toggle("hidden", s !== id)); }
function toast(msg) {
  const el = $("toast"); el.textContent = msg; el.classList.remove("hidden");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.add("hidden"), 2800);
}
function emitAck(event, data={}) {
  return new Promise(resolve => socket.emit(event, data, result => {
    if (!result?.ok) toast(result?.error || "Có lỗi xảy ra.");
    resolve(result || {ok:false});
  }));
}
function openNameModal(action) {
  pendingRoomAction = action; $("nickname").value = myName; renderAvatarPicker();
  $("nameModal").classList.remove("hidden"); setTimeout(()=>$("nickname").focus(),100);
}
function closeNameModal() { $("nameModal").classList.add("hidden"); }
async function proceedName() {
  const name = $("nickname").value.trim();
  if (!name) return toast("Hãy nhập nickname nhé.");
  myName = name;
  closeNameModal();
  if (pendingRoomAction?.type === "create") {
    const r = await emitAck("room:create", {name, avatar:myAvatar});
    if (r.ok) { myRoom = r.code; history.replaceState({}, "", `/?room=${r.code}`); }
  } else if (pendingRoomAction?.type === "join") {
    const code = pendingRoomAction.code || $("roomCode").value.trim().toUpperCase();
    const r = await emitAck("room:join", {code,name,avatar:myAvatar});
    if (r.ok) { myRoom = r.code; history.replaceState({}, "", `/?room=${r.code}`); }
  }
  pendingRoomAction = null;
}
$("confirmName").onclick = proceedName;
$("cancelName").onclick = closeNameModal;
$("nickname").addEventListener("keydown",e=>{if(e.key==="Enter")proceedName()});
$("createBtn").onclick = () => openNameModal({type:"create"});
$("joinBtn").onclick = () => {
  const code = $("roomCode").value.trim().toUpperCase();
  if (!code) return toast("Nhập mã phòng trước nhé.");
  openNameModal({type:"join",code});
};
$("roomCode").addEventListener("keydown",e=>{if(e.key==="Enter")$("joinBtn").click()});
$("startBtn").onclick = async () => { const r=await emitAck("game:start"); if(r.ok) toast("Ván chơi bắt đầu!"); };
$("copyLink").onclick = async () => {
  const url = `${location.origin}/?room=${myRoom}`;
  try { await navigator.clipboard.writeText(url); toast("Đã sao chép link mời!"); }
  catch { prompt("Sao chép link này để mời bạn:",url); }
};
async function drawWithAnimation() {
  if ($("drawBtn").disabled) return;
  $("drawDeck").classList.remove("drawing"); void $("drawDeck").offsetWidth; $("drawDeck").classList.add("drawing");
  const ghost = document.createElement("div"); ghost.className = "flying-card"; ghost.innerHTML = "🐾";
  const deckRect = $("drawDeck").getBoundingClientRect(), handRect = $("myHand").getBoundingClientRect();
  ghost.style.setProperty("--sx", `${deckRect.left + deckRect.width/2}px`); ghost.style.setProperty("--sy", `${deckRect.top + deckRect.height/2}px`);
  ghost.style.setProperty("--ex", `${handRect.left + handRect.width/2}px`); ghost.style.setProperty("--ey", `${handRect.top + 25}px`);
  document.body.appendChild(ghost); setTimeout(() => ghost.remove(), 650);
  await new Promise(resolve=>setTimeout(resolve,520));
  await emitAck("game:draw");
}
$("drawBtn").onclick = drawWithAnimation;
$("drawDeck").onclick = () => $("drawBtn").click();
$("leaveBtn").onclick = () => {
  if(confirm("Rời khỏi bàn chơi?")) { socket.emit("room:leave"); location.href="/"; }
};
$("backHome").onclick = () => { socket.emit("room:leave"); location.href="/"; };
$("cancelTarget").onclick = () => $("targetModal").classList.add("hidden");

socket.on("connect",()=>{
  $("connection").classList.add("online"); $("connection").innerHTML="<i></i> Đã kết nối";
  const params = new URLSearchParams(location.search), code = params.get("room");
  if(code && !myRoom) { $("roomCode").value=code; openNameModal({type:"join",code}); }
});
socket.on("disconnect",()=>{ $("connection").classList.remove("online"); $("connection").innerHTML="<i></i> Mất kết nối"; toast("Mất kết nối máy chủ. Đang thử kết nối lại..."); });

socket.on("room:update",({room,myHand:hand})=>{
  myRoom=room.code; myHand=hand||[]; render(room);
});
function render(room) {
  $("lobbyCode").textContent=room.code; $("gameCode").textContent=room.code;
  $("inviteLink").textContent=`${location.origin}/?room=${room.code}`;
  $("playerCount").textContent=`${room.players.length}/6`;
  $("lobbyPlayers").innerHTML=room.players.map((p)=>`
    <div class="lobby-player">${avatarMarkup(p.avatar)}
    <div><b>${esc(p.name)}</b><small>${p.connected===false?"Mất kết nối": "Đã sẵn sàng"}</small></div>
    ${p.id===room.hostId?'<span class="host-tag">CHỦ PHÒNG</span>':""}</div>`).join("");
  const isHost = room.hostId===socket.id;
  $("startBtn").classList.toggle("hidden",!isHost);
  $("lobbyHint").textContent=room.players.length<2?"Cần ít nhất 2 người để bắt đầu.":(isHost?"Mọi người đã sẵn sàng? Bắt đầu thôi!":"Đang chờ chủ phòng bắt đầu...");
  if(room.status==="lobby"){showScreen("lobby");return;}
  if(room.status==="finished"){
    const winner=room.players.find(p=>p.id===room.winnerId);
    $("winnerTitle").textContent=winner?(winner.id===socket.id?"Bạn đã chiến thắng!":`${winner.name} chiến thắng!`):"Ván chơi kết thúc";
    $("winnerText").textContent=winner?"Người sống sót cuối cùng đã giành chiến thắng.":"Không còn người chơi.";
    const winnerAvatar=winner?Math.max(0,Math.min(7,Number(winner.avatar)||0)):0;
    $("winnerAvatar").innerHTML=winner?avatarMarkup(winnerAvatar,"winner-cat")+`<span class="winner-crown">👑</span>`:"🏆";
    $("winnerAvatar").classList.toggle("winner-loser",!!winner && winner.id!==socket.id);
    showScreen("finished"); if(winner?.id===socket.id) playSound("win"); return;
  }
  showScreen("game");
  const current=room.players.find(p=>p.id===room.currentPlayerId);
  $("turnLabel").textContent=room.pendingDefuse===socket.id?"Bạn đang gỡ bom!":current?(current.id===socket.id?"ĐẾN LƯỢT CỦA BẠN":"Đang chờ "+current.name):"Đang chơi";
  $("lastMessage").textContent=room.lastMessage||"";
  if(room.lastMessage && room.lastMessage!==lastRoomMessage){
    activityLog.unshift(room.lastMessage); activityLog=activityLog.slice(0,5);
    animatePlayerAction(room.lastMessage, room);
    if(/rút trúng Mèo Nổ/i.test(room.lastMessage)) showExplosion();
    else if(/đã rút một lá bài/i.test(room.lastMessage)) playSound("draw");
    else if(/chiến thắng/i.test(room.lastMessage)) playSound("win");
    else playSound("card");
    lastRoomMessage=room.lastMessage;
  }
  const oldLog=$("activityLog");
  if(oldLog) oldLog.innerHTML=activityLog.map(line=>`<div class="activity-item">🐾 ${esc(line)}</div>`).join("");
  $("deckCount").textContent=`${room.drawCount} LÁ`;
  $("myName").textContent=myName||room.players.find(p=>p.id===socket.id)?.name||"Bạn";
  const me=room.players.find(p=>p.id===socket.id);
  if(me) { $("myAvatar").style.setProperty("--avatar",`url('/avatars/cat-${Math.max(0,Math.min(7,Number(me.avatar)||0))}.webp')`); $("myAvatar").classList.toggle("avatar-scared",(room.lastMessage||"").includes(me.name+" rút trúng")); }
  $("myStatus").textContent=me?.alive?"Bài trên tay chỉ bạn nhìn thấy":"Bạn đã bị loại";
  $("opponents").innerHTML=room.players.filter(p=>p.id!==socket.id).map(p=>`
    <div class="opponent ${p.id===room.currentPlayerId?"current":""} ${!p.alive?"dead":""}">
      ${avatarMarkup(p.avatar)}<span class="mood-bubble">${!p.alive?"💫":(room.lastMessage||"").includes(p.name+" rút trúng")?"😱":p.id===room.currentPlayerId?"✨":"🐾"}</span><b>${esc(p.name)}</b><small>${p.alive?`${p.cardCount} lá bài`:"Đã bị loại"}</small>
    </div>`).join("");
  const newCardId = myHand.find(c=>!previousHandIds.has(c.id))?.id;
  $("myHand").innerHTML=myHand.map(c=>`
    <button class="card ${c.color} type-${c.type} ${selectedCard===c.id?"selected":""} ${c.id===newCardId?"card-arrive":""}" data-id="${c.id}" title="${esc(c.description)}">
      <span class="card-shine"></span><span class="card-art">${cardIllustration(c.type)}</span><b>${esc(c.name)}</b><small>${esc(c.description)}</small>
    </button>`).join("");
  previousHandIds = new Set(myHand.map(c=>c.id));
  [...$("myHand").querySelectorAll(".card")].forEach(el=>el.onclick=()=>playCard(el.dataset.id,room));
  $("drawBtn").disabled=room.currentPlayerId!==socket.id||!me?.alive||!!room.pendingDefuse;
  $("drawBtn").style.opacity=$("drawBtn").disabled?".45":"1";
  const peek=$("peekArea");
  if(room.peekFor===socket.id && room.peekCards?.length){
    peek.classList.remove("hidden"); peek.innerHTML=room.peekCards.map(c=>`<span class="peek-chip" title="${esc(c.name)}">${c.emoji}</span>`).join("");
  } else {peek.classList.add("hidden");peek.innerHTML="";}
  if(room.pendingDefuse===socket.id) $("defuseModal").classList.remove("hidden");
  else $("defuseModal").classList.add("hidden");
}
function esc(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function animatePlayedCard(cardId) {
  const el=[...$("myHand").querySelectorAll(".card")].find(x=>x.dataset.id===cardId);
  if(el){el.classList.add("card-play");await new Promise(resolve=>setTimeout(resolve,260));}
}
async function playCard(cardId,room) {
  const card=myHand.find(c=>c.id===cardId); if(!card)return;
  let targetId=null;
  if(card.type==="steal"||card.type==="cat"){
    const targets=room.players.filter(p=>p.id!==socket.id&&p.alive);
    if(!targets.length)return toast("Không có mục tiêu hợp lệ.");
    $("targetList").innerHTML=targets.map(p=>`<button data-target="${p.id}">🎯 ${esc(p.name)} · ${p.cardCount} lá</button>`).join("");
    $("targetModal").classList.remove("hidden");
    $("targetList").querySelectorAll("button").forEach(b=>b.onclick=async()=>{
      $("targetModal").classList.add("hidden");
      await animatePlayedCard(cardId);
      await emitAck("game:play",{cardId,targetId:b.dataset.target});
    });
    return;
  }
  if(card.type==="cat")return;
  await animatePlayedCard(cardId);
  const r=await emitAck("game:play",{cardId});
  if(r.ok) toast(`Đã sử dụng: ${card.name}`);
}
document.querySelectorAll(".defuse-options button").forEach(b=>b.onclick=async()=>{
  const r=await emitAck("game:defuse",{position:b.dataset.position});
  if(r.ok)$("defuseModal").classList.add("hidden");
});
window.addEventListener("beforeunload",()=>{});

// Sound can be toggled from the game header or with the S key.
function updateSoundButton(){const b=$("soundToggle");if(b)b.textContent=soundEnabled?"🔊 Âm thanh":"🔇 Tắt tiếng";}
if($("soundToggle")) $("soundToggle").onclick=()=>{soundEnabled=!soundEnabled;updateSoundButton();if(soundEnabled)playSound("card");toast(soundEnabled?"Đã bật âm thanh":"Đã tắt âm thanh")};
document.addEventListener("keydown",e=>{if(e.key.toLowerCase()==="s" && !e.repeat){soundEnabled=!soundEnabled;updateSoundButton();toast(soundEnabled?"Đã bật âm thanh":"Đã tắt âm thanh")}});
updateSoundButton();
