import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { requireSession, watchProfile } from "./account.js?v=5";
import { BOTS, getBot, chooseMove } from "./moon-engine-v2.js?v=2";
const $=id=>document.getElementById(id);
const FILES="abcdefgh";
const PIECE_NAMES={k:"king",q:"queen",r:"rook",b:"bishop",n:"knight",p:"pawn"};
const boardEl=$("board"),statusEl=$("status"),soundBtn=$("sound-btn");
const startBtn=$("start-btn"),undoBtn=$("undo-btn"),resignBtn=$("resign-btn");
let sessionReady=false,currentUser=null,unsubscribeProfile=null;
let game=new Chess(),playerColor="w",orientation="w",botId="gibbous",active=false,hasPlayed=false;
let selected=null,premove=null,pendingPromotion=null,lastMove=[],thinking=false;
let worker=null,pendingEngine=null,requestCounter=0,watchdog=null,replyTimer=null,workerUnavailable=false;
let clock=null,timerHandle=null,drag=null,suppressClick=false,clickResetTimer=null;
const opposite=c=>c==="w"?"b":"w";
function sqIndex(s){return (8-Number(s[1]))*8+FILES.indexOf(s[0]);}
function sqName(i){return FILES[i%8]+(8-Math.floor(i/8));}
function displayColor(c){return c==="w"?"White":"Black";}
function setStatus(text,type=""){statusEl.textContent=text;statusEl.className="bot-status"+(type?" "+type:"");}
function pieceAt(i){const p=game.get(sqName(i));return p?{color:p.color,type:p.type}:null;}
function currentHistory(){return game.history({verbose:true});}
function renderBot(){
  const b=getBot(botId);
  $("bot-name-label").textContent=b.name;$("bot-elo").textContent=b.elo+" ELO target";$("bot-symbol").textContent=b.symbol;
  for(const btn of $("bot-options").querySelectorAll("button")){btn.setAttribute("aria-pressed",String(btn.dataset.bot===botId));btn.disabled=active;}
}
function createBotOptions(){
  $("bot-options").replaceChildren(...BOTS.map(bot=>{
    const btn=document.createElement("button");btn.type="button";btn.className="bot-choice";btn.dataset.bot=bot.id;
    const symbol=document.createElement("span");symbol.textContent=bot.symbol;symbol.setAttribute("aria-hidden","true");
    const info=document.createElement("div"),name=document.createElement("strong"),rating=document.createElement("small");
    name.textContent=bot.name;rating.textContent=bot.elo+" ELO";info.append(name,rating);btn.append(symbol,info);
    btn.addEventListener("click",()=>{if(!active){botId=bot.id;renderBot();}});
    return btn;
  }));renderBot();
}
function canInput(){return sessionReady&&active&&!pendingPromotion;}
function renderControls(){
  startBtn.disabled=!sessionReady||active;startBtn.textContent=hasPlayed?"Rematch":"Play bot";
  undoBtn.disabled=!active||!currentHistory().some(m=>m.color===playerColor);
  resignBtn.disabled=!active;$("color-choice").disabled=active;$("clock-choice").disabled=active;
  $("cancel-premove").hidden=!premove;
  $("promotion").hidden=!pendingPromotion;
  boardEl.setAttribute("aria-disabled",String(!canInput()));renderBot();
}
function formatClock(ms){if(ms==null)return "∞";const sec=Math.max(0,Math.ceil(ms/1000));return Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");}
function renderClocks(){
  const bot=opposite(playerColor),turn=game.turn();
  for(const [id,color] of [["bot-clock",bot],["player-clock",playerColor]]){
    const el=$(id);const left=clock?.remaining[color]??null;
    el.textContent=formatClock(left);el.classList.toggle("running",active&&!!clock&&turn===color);el.classList.toggle("low",left!==null&&left<15000);
  }
}
function clearClock(){clearInterval(timerHandle);timerHandle=null;}
function tickClock(){
  if(!active)return false;
  if(!clock)return true;
  const now=Date.now(),color=game.turn(),elapsed=Math.max(0,now-clock.last);
  clock.last=now;clock.remaining[color]=Math.max(0,clock.remaining[color]-elapsed);
  renderClocks();
  if(clock.remaining[color]===0){finish(color===playerColor?"loss":"win","Time expired",displayColor(color)+" ran out of time.");return false;}
  return true;
}
function renderHistory(){
  const history=currentHistory(),el=$("move-history");
  if(!history.length){const p=document.createElement("p");p.className="bot-note";p.textContent="No moves yet.";el.replaceChildren(p);}
  else{
    const rows=[];
    for(let i=0;i<history.length;i+=2){
      const row=document.createElement("div");row.className="bot-move-row";
      for(const v of [i/2+1+".",history[i]?.san||"",history[i+1]?.san||""]){const span=document.createElement("span");span.textContent=v;row.append(span);}rows.push(row);
    }
    el.replaceChildren(...rows);el.scrollTop=el.scrollHeight;
  }
  for(const [id,color] of [["player-captures",playerColor],["bot-captures",opposite(playerColor)]]){
    const captures=history.filter(m=>m.color===color&&m.captured);
    $(id).replaceChildren(...captures.map(m=>{const img=document.createElement("img");img.src=(opposite(color)==="w"?"white-":"black-")+PIECE_NAMES[m.captured]+".png";img.alt=PIECE_NAMES[m.captured];return img;}));
  }
}
function showTurn(){
  if(!active)return;
  const check=game.isCheck()?" · Check!":"";
  if(game.turn()===playerColor)setStatus(displayColor(playerColor)+" to move"+check+".","good");
  else setStatus(getBot(botId).name+" is thinking"+check+"…");
}
function clearEngine(terminate=false){
  clearTimeout(watchdog);watchdog=null;clearTimeout(replyTimer);replyTimer=null;pendingEngine=null;thinking=false;
  if(terminate&&worker){worker.terminate();worker=null;}
}
function finish(kind,title,detail){
  if(!active)return;
  active=false;hasPlayed=true;clearClock();clearEngine(true);cleanupDrag();selected=null;premove=null;pendingPromotion=null;
  $("result").hidden=false;$("result").className="bot-result"+(kind==="win"?" win":kind==="loss"?" loss":"");
  $("result-title").textContent=title;$("result-detail").textContent=detail;
  setStatus(detail,kind==="win"?"good":kind==="loss"?"bad":"");
  renderClocks();renderControls();renderBoard();renderHistory();
  playSound(kind==="win"?"mate":kind==="loss"?"error":"move");
}
function checkGameEnd(){
  if(!active)return true;
  if(game.isCheckmate()){const winner=opposite(game.turn());finish(winner===playerColor?"win":"loss",winner===playerColor?"You win!":getBot(botId).name+" wins",displayColor(winner)+" wins by checkmate.");return true;}
  if(game.isStalemate()){finish("draw","Draw","Stalemate.");return true;}
  if(game.isInsufficientMaterial()){finish("draw","Draw","Insufficient mating material.");return true;}
  if(game.isThreefoldRepetition()){finish("draw","Draw","Threefold repetition.");return true;}
  if(game.isDrawByFiftyMoves?.()||game.isDraw()){finish("draw","Draw","Draw by chess rules.");return true;}
  return false;
}
function resetPreview(){
  clearEngine(true);clearClock();cleanupDrag();game=new Chess();active=false;playerColor=$("color-choice").value==="b"?"b":"w";orientation=playerColor;
  selected=null;premove=null;pendingPromotion=null;lastMove=[];clock=null;
  $("result").hidden=true;setStatus(sessionReady?"Choose your opponent and start a game.":"Checking account…");
  renderBoard();renderHistory();renderClocks();renderControls();
}
function startGame(){
  if(active||!sessionReady)return;
  clearEngine(true);clearClock();cleanupDrag();game=new Chess();active=true;hasPlayed=true;workerUnavailable=false;
  $("engine-notice").hidden=true;$("result").hidden=true;
  const color=$("color-choice").value;playerColor=color==="random"?(Math.random()<.5?"w":"b"):color;orientation=playerColor;
  selected=null;lastMove=[];premove=null;pendingPromotion=null;
  const mins=Number($("clock-choice").value);
  clock=mins>0?{remaining:{w:mins*60000,b:mins*60000},last:Date.now()}:null;
  if(clock)timerHandle=setInterval(tickClock,100);
  renderBoard();renderHistory();renderClocks();renderControls();showTurn();
  if(game.turn()!==playerColor)requestBot();
}
function applyMove(move){
  if(!tickClock())return false;
  let result;try{result=game.move(move);}catch{return false;}
  if(!result)return false;
  if(clock)clock.last=Date.now();
  lastMove=[sqIndex(result.from),sqIndex(result.to)];selected=null;pendingPromotion=null;
  playSound(result.isCapture()||result.isEnPassant()?"capture":game.isCheck()?"check":"move");
  renderBoard();renderHistory();renderClocks();renderControls();
  if(checkGameEnd())return true;
  showTurn();return true;
}
function attemptPlayerMove(fromIndex,toIndex,queued=false,promote=null){
  if(!active||game.turn()!==playerColor||!tickClock())return;
  const from=sqName(fromIndex),to=sqName(toIndex);
  selected=null;
  const legal=pieceAt(fromIndex)?.color===playerColor?game.moves({square:from,verbose:true}).filter(m=>m.to===to):[];
  if(!legal.length){setStatus(queued?"Premove canceled: not legal after the reply.":"Illegal move. Try another square.","bad");renderBoard();return;}
  if(legal.some(m=>m.promotion)&&!promote){
    pendingPromotion={from:fromIndex,to:toIndex};
    $("promotion-options").replaceChildren(...["q","r","b","n"].map(type=>{
      const btn=document.createElement("button");btn.type="button";btn.setAttribute("aria-label","Promote to "+PIECE_NAMES[type]);
      const img=document.createElement("img");img.src=(playerColor==="w"?"white-":"black-")+PIECE_NAMES[type]+".png";img.alt=PIECE_NAMES[type];btn.append(img);
      btn.onclick=()=>{const pending=pendingPromotion;if(!pending)return;pendingPromotion=null;attemptPlayerMove(pending.from,pending.to,queued,type);};
      return btn;
    }));
    setStatus("Choose a piece to promote your pawn.");renderControls();renderBoard();return;
  }
  const move={from,to,...(promote?{promotion:promote}:{})};
  if(applyMove(move)&&active)requestBot();
}
function queuePremove(from,to){
  if(!canInput()||game.turn()===playerColor||from===to||pieceAt(from)?.color!==playerColor)return;
  premove={from,to};selected=null;
  setStatus("Premove queued: "+sqName(from)+" → "+sqName(to)+".");renderBoard();renderControls();
}
function cancelPremove(){
  if(!premove&&!(game.turn()!==playerColor&&selected!==null))return;
  premove=null;selected=null;showTurn();renderControls();renderBoard();
}
function handleSquareClick(index){
  if(!canInput()||!tickClock())return;
  const own=pieceAt(index)?.color===playerColor;
  if(selected===null){
    if(own){premove=null;selected=index;renderBoard();renderControls();}
    else if(premove)cancelPremove();
    return;
  }
  if(selected===index){selected=null;renderBoard();return;}
  if(own){premove=null;selected=index;renderBoard();renderControls();return;}
  const from=selected;
  if(game.turn()!==playerColor)queuePremove(from,index);else attemptPlayerMove(from,index);
}
function receiveBot(req,move){
  if(pendingEngine!==req||!active||game.turn()===playerColor)return;
  clearTimeout(watchdog);watchdog=null;clearTimeout(replyTimer);
  const delay=Math.max(0,220-(Date.now()-req.started));
  replyTimer=setTimeout(()=>{
    if(pendingEngine!==req||!tickClock()||game.turn()===playerColor)return;
    pendingEngine=null;replyTimer=null;thinking=false;
    if(!move||!applyMove(move)){if(active){finish("draw","Engine unavailable","The bot could not produce a legal move. Start a new game.");}return;}
    if(!active)return;
    const queued=premove;premove=null;
    if(selected!==null&&pieceAt(selected)?.color!==playerColor)selected=null;
    renderBoard();renderControls();
    if(queued)attemptPlayerMove(queued.from,queued.to,true);
  },delay);
}
function fallback(req){
  if(pendingEngine!==req||!active)return;
  clearTimeout(watchdog);watchdog=null;
  if(worker){worker.terminate();worker=null;}
  workerUnavailable=true;$("engine-notice").hidden=false;
  try{
    const result=chooseMove(game,botId,{maxTime:140,maxDepth:2,maxNodes:1300});
    receiveBot(req,result.move);
  }catch(error){console.error("MoonChess fallback error",error);finish("draw","Engine unavailable","The bot could not start. Try a new game.");}
}
function requestBot(){
  if(!active||game.turn()===playerColor||!tickClock()||pendingEngine)return;
  thinking=true;const req={id:++requestCounter,started:Date.now()};pendingEngine=req;
  showTurn();renderControls();renderBoard();
  if(workerUnavailable){setTimeout(()=>fallback(req),0);return;}
  try{
    if(!worker){
   worker = new Worker(new URL("./moon-engine-worker-variety.js?v=1", import.meta.url), {type:"module"});
      worker.onmessage=event=>{
        const current=pendingEngine;if(!current||event.data?.id!==current.id)return;
        if(event.data.error)fallback(current);else receiveBot(current,event.data.move);
      };
      worker.onerror=()=>{if(pendingEngine)fallback(pendingEngine);};
    }
    const history=currentHistory().map(m=>({from:m.from,to:m.to,...(m.promotion?{promotion:m.promotion}:{})}));
    worker.postMessage({id:req.id,fen:game.fen(),history,bot:botId});
    watchdog=setTimeout(()=>fallback(req),9000);
  }catch(error){console.warn("Worker unavailable",error);fallback(req);}
}
function undoTurn(){
  if(!active||!currentHistory().some(m=>m.color===playerColor)||!tickClock())return;
  clearEngine(true);cleanupDrag();selected=null;premove=null;pendingPromotion=null;
  game.undo();if(game.turn()!==playerColor&&currentHistory().length)game.undo();
  const last=currentHistory().at(-1);lastMove=last?[sqIndex(last.from),sqIndex(last.to)]:[];
  if(clock)clock.last=Date.now();
  renderBoard();renderHistory();renderClocks();renderControls();showTurn();
  if(game.turn()!==playerColor)requestBot();
}

const SOUND_KEY = "moonchess.sound";
let soundOn = true;
try { soundOn = localStorage.getItem(SOUND_KEY) !== "off"; } catch {}
let audioCtx = null;
function updateSoundButton() {
  soundBtn.textContent = soundOn ? "Sound: On" : "Sound: Off";
  soundBtn.setAttribute("aria-pressed", String(soundOn));
}
soundBtn.addEventListener("click", () => {
  soundOn = !soundOn;
  try { localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off"); } catch {}
  updateSoundButton();
  if (soundOn) playSound("move");
});
updateSoundButton();
function playSound(kind) {
  if (!soundOn) return;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!audioCtx) audioCtx = new Context();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const notes = kind === "mate" ? [[660,0,.11],[880,.13,.17],[1100,.33,.22]]
      : kind === "error" ? [[220,0,.11],[165,.12,.15]]
      : kind === "capture" ? [[180,0,.055],[120,.045,.09]]
      : kind === "check" ? [[520,0,.09],[680,.1,.1]]
      : [[410,0,.045],[310,.045,.06]];
    for (const [freq,delay,duration] of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = kind === "mate" ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq, now+delay);
      gain.gain.setValueAtTime(0.0001,now+delay);
      gain.gain.exponentialRampToValueAtTime(0.065,now+delay+.008);
      gain.gain.exponentialRampToValueAtTime(0.0001,now+delay+duration);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now+delay); osc.stop(now+delay+duration+.01);
    }
  } catch (e) { console.warn("Audio unavailable",e); }
}

function renderBoard() {
  if (!game) return;
  boardEl.replaceChildren();
  const enabled=canInput();
  boardEl.setAttribute("aria-disabled",String(!enabled));
  const destinations=enabled&&game.turn()===playerColor&&selected!==null?game.moves({square:sqName(selected),verbose:true}):[];
  const flipped=orientation==="b";
  for(let display=0;display<64;display++) {
    const i=flipped ? 63-display : display;
    const row=Math.floor(i/8),col=i%8;
    const square=document.createElement("button");
    square.type="button"; square.dataset.index=i;
    square.className="sq "+((row+col)%2===0?"light":"dark");
    if(selected===i) square.classList.add("selected");
    if(lastMove.includes(i)) square.classList.add("last");
    if(premove&&(premove.from===i||premove.to===i))square.classList.add("premove");
    if(drag?.moved&&drag.from===i)square.classList.add("dragging");
    if(!enabled){square.tabIndex=-1;square.setAttribute("aria-disabled","true");}
    if(destinations.length) {
      if(destinations.some(move=>move.to===sqName(i))) {
        const isCapture=destinations.some(move=>move.to===sqName(i) && (move.isCapture() || move.isEnPassant()));
        square.classList.add(isCapture ? "legal-capture" : "legal-dot");
      }
    }
    const piece=pieceAt(i);
    if(piece?.type==="k"&&piece.color===game.turn()&&game.isCheck())square.classList.add("in-check");
    square.setAttribute("aria-label",piece ? `${sqName(i)} ${piece.color==="w"?"white":"black"} ${PIECE_NAMES[piece.type]}` : sqName(i));
    if(piece) {
      const span=document.createElement("span");
      span.className="piece "+piece.color;
      span.setAttribute("aria-hidden","true");
      const img=document.createElement("img");
      img.src=(piece.color==="w"?"white-":"black-")+PIECE_NAMES[piece.type]+".png";
      img.alt=""; img.draggable=false;
      img.style.width="90%"; img.style.height="90%";
      img.style.objectFit="contain"; img.style.pointerEvents="none";
      span.appendChild(img); square.appendChild(span);
    }
    // Coordinates follow the player's board orientation.
    if(display % 8 === 0) {
      const rank=document.createElement("span");
      rank.className="coordinate rank-label";
      rank.textContent=sqName(i)[1];
      rank.setAttribute("aria-hidden","true");
      square.appendChild(rank);
    }
    if(Math.floor(display / 8) === 7) {
      const file=document.createElement("span");
      file.className="coordinate file-label";
      file.textContent=sqName(i)[0];
      file.setAttribute("aria-hidden","true");
      square.appendChild(file);
    }
    square.addEventListener("click",()=>handleSquareClick(i));
    boardEl.appendChild(square);
  }
}


function findBoardSquare(x,y) {
  const el=document.elementFromPoint(x,y);
  const sq=el?.closest(".sq");
  return sq && boardEl.contains(sq) ? sq : null;
}
function clearDropTargets() { boardEl.querySelectorAll(".drop-target").forEach(sq=>sq.classList.remove("drop-target")); }
function cleanupDrag() {
  if(!drag)return;
  const {sourceSquare,pointerId,ghost}=drag;
  ghost?.remove(); sourceSquare.classList.remove("dragging");boardEl.querySelectorAll(".dragging").forEach(sq=>sq.classList.remove("dragging"));clearDropTargets();
  if(sourceSquare.hasPointerCapture?.(pointerId))try{sourceSquare.releasePointerCapture(pointerId);}catch{}
  drag=null;
}
boardEl.addEventListener("pointerdown",event=>{
  if(!canInput()||!tickClock()||drag||!event.isPrimary||event.button!==0)return;
  const square=event.target.closest(".sq");
  if(!square||!square.querySelector(".piece"))return;
  const from=Number(square.dataset.index),piece=pieceAt(from);
  if(!piece||piece.color!==playerColor)return;
  if(game.turn()!==playerColor&&premove){premove=null;boardEl.querySelectorAll(".premove").forEach(sq=>sq.classList.remove("premove"));renderControls();}
  drag={pointerId:event.pointerId,from,piece,sourceSquare:square,size:square.getBoundingClientRect().width,startX:event.clientX,startY:event.clientY,moved:false,ghost:null};
  square.setPointerCapture(event.pointerId);
});
document.addEventListener("pointermove",event=>{
  if(!drag||event.pointerId!==drag.pointerId)return;
  if(!drag.moved) {
    if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<5)return;
    drag.moved=true;
    const size=drag.size;
    const ghost=document.createElement("div");
    ghost.className="drag-piece "+drag.piece.color;
    const img=document.createElement("img");
    img.src=(drag.piece.color==="w"?"white-":"black-")+PIECE_NAMES[drag.piece.type]+".png";
    img.alt="";img.draggable=false;
    img.style.width="100%";img.style.height="100%";img.style.objectFit="contain";
    ghost.appendChild(img);
    ghost.style.width=size+"px";ghost.style.height=size+"px";
    document.body.appendChild(ghost);drag.ghost=ghost;
    drag.sourceSquare.classList.add("dragging");
    boardEl.querySelectorAll(".sq").forEach(sq=>{if(Number(sq.dataset.index)===drag.from)sq.classList.add("dragging");});
  }
  event.preventDefault();
  drag.ghost.style.left=event.clientX+"px";drag.ghost.style.top=event.clientY+"px";
  clearDropTargets();
  const target=findBoardSquare(event.clientX,event.clientY);
  if(target&&target!==drag.sourceSquare)target.classList.add("drop-target");
},{passive:false});
document.addEventListener("pointerup",event=>{
  if(!drag||event.pointerId!==drag.pointerId)return;
  const from=drag.from,wasMoved=drag.moved;
  const target=wasMoved?findBoardSquare(event.clientX,event.clientY):null;
  const to=target?Number(target.dataset.index):null;
  cleanupDrag();
  if(!wasMoved)return;
  suppressClick=true;clearTimeout(clickResetTimer);
  clickResetTimer=setTimeout(()=>{suppressClick=false;},350);
  if(to===null||to===from||!canInput()||!tickClock())return;
  if(game.turn()!==playerColor)queuePremove(from,to);else attemptPlayerMove(from,to,false);
});
document.addEventListener("pointercancel",event=>{if(drag&&event.pointerId===drag.pointerId)cleanupDrag();});
window.addEventListener("blur",cleanupDrag);
boardEl.addEventListener("click",event=>{
  if(!suppressClick)return;
  event.preventDefault();event.stopImmediatePropagation();
  suppressClick=false;clearTimeout(clickResetTimer);
},true);



startBtn.addEventListener("click",startGame);
undoBtn.addEventListener("click",undoTurn);
resignBtn.addEventListener("click",()=>{if(active&&tickClock())finish("loss",getBot(botId).name+" wins","You resigned.");});
$("cancel-premove").addEventListener("click",cancelPremove);
$("flip-btn").addEventListener("click",()=>{cleanupDrag();orientation=opposite(orientation);renderBoard();});
$("color-choice").addEventListener("change",()=>{if(!active){playerColor=$("color-choice").value==="b"?"b":"w";orientation=playerColor;renderBoard();renderHistory();}});
document.addEventListener("keydown",event=>{if(event.key==="Escape")cancelPremove();});
boardEl.addEventListener("contextmenu",event=>{if(premove){event.preventDefault();cancelPremove();}});
document.addEventListener("visibilitychange",()=>{if(active)tickClock();});
window.addEventListener("pagehide",()=>{if(active)finish("draw","Game ended","You left the game page.");else{clearEngine(true);clearClock();}});
createBotOptions();resetPreview();
requireSession(user=>{
  if(unsubscribeProfile){unsubscribeProfile();unsubscribeProfile=null;}
  if(active)finish("draw","Game ended","Session changed.");
  currentUser=user;sessionReady=true;
  $("player-name").textContent=user?(user.displayName||"You"):"Guest";
  $("coin-count").textContent="0";
  if(user)unsubscribeProfile=watchProfile(user.uid,data=>{$("coin-count").textContent=Number(data?.coins)||0;});
  resetPreview();
});
