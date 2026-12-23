import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { requireSession, watchProfile } from "./account.js?v=5";
import { RushRun, chooseRushPuzzle, formatClock } from "./rush-engine.js?v=1";

const $=id=>document.getElementById(id);
const FILES="abcdefgh";
const PIECE_NAMES={k:"king",q:"queen",r:"rook",b:"bishop",n:"knight",p:"pawn"};
const boardEl=$("board"), statusEl=$("status"), soundBtn=$("sound-btn");
const dataSets=[
  typeof MOONCHESS_MATEIN1!=="undefined"?MOONCHESS_MATEIN1:[],
  typeof MOONCHESS_MATEIN2!=="undefined"?MOONCHESS_MATEIN2:[],
  typeof MOONCHESS_MATEIN3!=="undefined"?MOONCHESS_MATEIN3:[]
];
const pools=dataSets.flatMap((list,i)=>Array.isArray(list)?list.map(p=>({...p,mate:i+1})):[]);
let sessionReady=false, currentUser=null, unsubscribeProfile=null;
let mode=3, run=null, startingBest=0, finishedShown=false;
let used=new Set(), timerHandle=null, transitionHandle=null;
let puzzle=null, chess=new Chess(), playerColor="w", step=0, selected=null;
let lastMove=[], solved=false, thinking=false, runId=0, premove=null;
let drag=null, suppressClick=false, clickResetTimer=null;
const localBests=new Map();

function sqIndex(name){return (8-Number(name[1]))*8+FILES.indexOf(name[0]);}
function sqName(i){return FILES[i%8]+(8-Math.floor(i/8));}
function setStatus(message,type=""){statusEl.textContent=message;statusEl.className=type;}
function pieceAt(index){const piece=chess.get(sqName(index));return piece?{color:piece.color,type:piece.type}:null;}
function moveUci(game,uci){
  if(typeof uci!=="string"||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci))return null;
  try{return game.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]||"q"});}
  catch{return null;}
}
function bestKey(){return "moonchess.rush.best.v1."+(currentUser?.uid||"guest")+"."+mode;}
function getBest(){
  let saved=0;
  try{saved=Number(localStorage.getItem(bestKey()))||0;}catch{}
  return Math.max(0,Math.floor(saved),localBests.get(bestKey())||0);
}
function saveBest(){
  if(!run||run.score<=getBest())return;
  localBests.set(bestKey(),run.score);
  try{localStorage.setItem(bestKey(),String(run.score));}catch{}
}
function renderClock(){
  const left=run?run.remaining():mode*60000;
  $("timer").textContent=formatClock(left);
  $("timer").classList.toggle("urgent",!!run?.active&&left<=15000);
}
function renderHud(){
  $("score").textContent=String(run?.score??0);
  $("best").textContent=String(getBest());
  const lives=run?.lives??3;
  $("lives").replaceChildren(...Array.from({length:3},(_,i)=>{
    const span=document.createElement("span");span.textContent="♥";span.className=i<lives?"":"lost";span.setAttribute("aria-hidden","true");return span;
  }));
  $("lives").setAttribute("aria-label",lives+" lives remaining");
  $("history").replaceChildren(...(run?.history??[]).slice(-12).map(correct=>{
    const chip=document.createElement("span");chip.textContent=correct?"✓":"×";if(!correct)chip.className="miss";chip.setAttribute("aria-label",correct?"Solved":"Failed");return chip;
  }));
  $("history-area").hidden=!(run?.history.length);
  renderClock();
}
function canPlay(){return sessionReady&&!!run?.active&&!solved;}
function clearCallbacks(){
  clearInterval(timerHandle);timerHandle=null;
  clearTimeout(transitionHandle);transitionHandle=null;
  runId++;premove=null;
  cleanupDrag();
}
function showTurn(){
  setStatus((playerColor==="w"?"White":"Black")+" to move. Find the checkmate.");
}
function updateMode(){
  $("mode3").setAttribute("aria-pressed",String(mode===3));
  $("mode5").setAttribute("aria-pressed",String(mode===5));
}
function resetIdle(){
  clearCallbacks();
  run=null;puzzle=null;chess=new Chess();playerColor="w";selected=null;lastMove=[];thinking=false;solved=false;
  $("summary").hidden=true;$("mode-picker").hidden=false;$("active-info").hidden=true;
  $("start-btn").hidden=false;$("end-btn").hidden=true;
  $("start-btn").textContent="Start Rush";$("start-btn").disabled=!sessionReady||!pools.length;
  setStatus(!sessionReady?"Checking account…":pools.length?"Ready when you are.":"No puzzles loaded. Check the three mate data files.",pools.length?"":"bad");
  updateMode();renderHud();renderBoard();
}
function finishView(){
  if(!run||run.active||finishedShown)return;
  finishedShown=true;clearCallbacks();thinking=false;solved=true;selected=null;
  saveBest();renderHud();renderBoard();
  const reasons={time:"Time is up!",lives:"All three lives used",stopped:"Run ended",exhausted:"No more playable puzzles"};
  $("result-label").textContent=reasons[run.reason]||"Rush finished";
  $("final-score").textContent=run.score;
  $("result-detail").textContent=run.score>startingBest?"New personal best!":mode+"-minute rush · "+run.score+" solved";
  $("summary").hidden=false;$("mode-picker").hidden=false;$("active-info").hidden=true;
  $("start-btn").hidden=false;$("start-btn").disabled=false;$("start-btn").textContent="Play again";
  $("end-btn").hidden=true;
  setStatus("Final score: "+run.score+". "+(run.score>startingBest?"Nice work!":"Try to beat your best."),"good");
}
function checkClock(){
  if(!run)return false;
  const active=run.check();
  renderClock();
  if(!active)finishView();
  return active;
}
function endRun(reason){
  if(!run?.active)return;
  if(run.check())run.finish(reason);
  finishView();
}
function startRun(){
  if(!sessionReady||run?.active||!pools.length)return;
  clearCallbacks();
  startingBest=getBest();
  used=new Set();
  run=new RushRun(mode);
  finishedShown=false;
  $("summary").hidden=true;$("mode-picker").hidden=true;$("active-info").hidden=false;
  $("start-btn").hidden=true;$("end-btn").hidden=false;
  renderHud();
  loadNextPuzzle();
  if(run.active)timerHandle=setInterval(checkClock,100);
}
function validPuzzle(p){
  if(!Array.isArray(p.moves)||p.moves.length!==2*p.mate-1)return false;
  try{
    const trial=new Chess(p.fen);
    for(const uci of p.moves)if(!moveUci(trial,uci))return false;
    return trial.isCheckmate();
  }catch{return false;}
}
function loadNextPuzzle(){
  if(!checkClock())return;
  cleanupDrag();clearTimeout(transitionHandle);transitionHandle=null;runId++;
  let next=null;
  // A broken record is skipped, never charged as a mistake.
  for(let i=0;i<40;i++){
    const choice=chooseRushPuzzle(pools,used,run.score);
    if(!choice)break;
    used.add(String(choice.id));
    if(validPuzzle(choice)){next=choice;break;}
  }
  if(!next){endRun("exhausted");return;}
  if(!checkClock())return;
  puzzle=next;chess=new Chess(puzzle.fen);playerColor=chess.turn();
  step=0;selected=null;lastMove=[];solved=false;thinking=false;premove=null;
  $("puzzle-title").textContent="Mate in "+puzzle.mate;
  $("puzzle-count").textContent="Puzzle "+(run.history.length+1);
  $("rating-info").textContent="Difficulty: "+puzzle.rating;
  showTurn();renderBoard();
}
function nextAfterFeedback(){
  const token=runId;
  transitionHandle=setTimeout(()=>{if(token===runId&&checkClock())loadNextPuzzle();},300);
}
function recordResult(correct){
  if(!run?.record(correct)){finishView();return;}
  selected=null;solved=true;thinking=true;premove=null;
  if(correct){playSound("mate");saveBest();setStatus("Checkmate! +1 point","good");}
  else{playSound("error");setStatus("Incorrect move. One life lost.","bad");boardEl.classList.remove("shake");void boardEl.offsetWidth;boardEl.classList.add("shake");}
  renderHud();renderBoard();
  if(!run.active)finishView();else nextAfterFeedback();
}
function clearPremove(){
  if(!thinking||!premove&&selected===null)return;
  premove=null;selected=null;setStatus("Opponent responding — premove canceled.");renderBoard();
}
function queuePremove(from,to){
  if(!canPlay()||!thinking||from===to||pieceAt(from)?.color!==playerColor)return;
  premove={from,to};selected=null;
  setStatus("Premove queued: "+sqName(from)+" → "+sqName(to)+". Esc to cancel.");renderBoard();
}
function handleSquareClick(index){
  if(!canPlay()||!checkClock())return;
  const own=pieceAt(index)?.color===playerColor;
  if(selected===null){
    if(own){premove=null;selected=index;renderBoard();}
    else if(thinking&&premove)clearPremove();
    return;
  }
  if(selected===index){selected=null;renderBoard();return;}
  if(own){premove=null;selected=index;renderBoard();return;}
  const from=selected;
  if(thinking)queuePremove(from,index);else attemptMove(from,index,false);
}
function attemptMove(fromIndex,toIndex,queued=false){
  if(!canPlay()||thinking||!checkClock())return;
  const from=sqName(fromIndex),to=sqName(toIndex),attempt=from+to,expected=puzzle.moves[step];
  const legal=pieceAt(fromIndex)?.color===playerColor?chess.moves({square:from,verbose:true}).filter(m=>m.to===to):[];
  if(!legal.length){setStatus(queued?"Premove canceled: not legal after the reply.":"Illegal move — try another square.","bad");selected=null;renderBoard();return;}
  // Preserve the existing puzzle player's automatic promotion handling.
  const promotion=(attempt===expected.slice(0,4)&&expected[4])||"q";
  const move=moveUci(chess,attempt+(legal.some(m=>m.promotion)?promotion:""));
  if(!move){setStatus("Illegal move — try another square.","bad");selected=null;renderBoard();return;}
  lastMove=[sqIndex(from),sqIndex(to)];selected=null;
  // A different legal move which actually checkmates also counts as solved.
  if(chess.isCheckmate()){recordResult(true);return;}
  if(attempt!==expected.slice(0,4)){recordResult(false);return;}
  step++;
  if(step>=puzzle.moves.length){thinking=true;setStatus("Puzzle data error. Skipping…","bad");renderBoard();nextAfterFeedback();return;}
  playSound(move.isCapture()||move.isEnPassant()?"capture":chess.isCheck()?"check":"move");
  thinking=true;setStatus("Good move! Opponent responding — you can premove.","good");renderBoard();
  const token=runId;
  transitionHandle=setTimeout(()=>{
    if(token!==runId||!checkClock())return;
    const reply=puzzle.moves[step],opponent=moveUci(chess,reply);
    if(!opponent){premove=null;selected=null;setStatus("Puzzle data error. Skipping…","bad");nextAfterFeedback();return;}
    playSound(opponent.isCapture()||opponent.isEnPassant()?"capture":chess.isCheck()?"check":"move");
    lastMove=[sqIndex(reply.slice(0,2)),sqIndex(reply.slice(2,4))];step++;thinking=false;
    const queued=premove;premove=null;
    if(selected!==null&&pieceAt(selected)?.color!==playerColor)selected=null;
    showTurn();renderBoard();
    if(queued)attemptMove(queued.from,queued.to,true);
  },225);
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
  if (!chess) return;
  boardEl.replaceChildren();
  const enabled=canPlay();
  boardEl.setAttribute("aria-disabled",String(!enabled));
  const destinations=enabled&&!thinking&&selected!==null?chess.moves({square:sqName(selected),verbose:true}):[];
  const flipped=playerColor==="b";
  for(let display=0;display<64;display++) {
    const i=flipped ? 63-display : display;
    const row=Math.floor(i/8),col=i%8;
    const square=document.createElement("button");
    square.type="button"; square.dataset.index=i;
    square.className="sq "+((row+col)%2===0?"light":"dark");
    if(selected===i) square.classList.add("selected");
    if(lastMove.includes(i)) square.classList.add("last");
    if(premove&&(premove.from===i||premove.to===i)){square.style.boxShadow="inset 0 0 0 4px #7fd5ff";square.style.backgroundColor="#5f8fbe";}
    if(drag?.moved&&drag.from===i)square.classList.add("dragging");
    if(!enabled){square.tabIndex=-1;square.setAttribute("aria-disabled","true");}
    if(destinations.length) {
      if(destinations.some(move=>move.to===sqName(i))) {
        const isCapture=destinations.some(move=>move.to===sqName(i) && (move.isCapture() || move.isEnPassant()));
        square.classList.add(isCapture ? "legal-capture" : "legal-dot");
      }
    }
    const piece=pieceAt(i);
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
  if(!canPlay()||!checkClock()||drag||!event.isPrimary||event.button!==0)return;
  const square=event.target.closest(".sq");
  if(!square||!square.querySelector(".piece"))return;
  const from=Number(square.dataset.index),piece=pieceAt(from);
  if(!piece||piece.color!==playerColor)return;
  if(thinking&&premove){premove=null;boardEl.querySelectorAll(".sq").forEach(sq=>{sq.style.boxShadow="";sq.style.backgroundColor="";});}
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
  if(to===null||to===from||!canPlay()||!checkClock())return;
  if(thinking)queuePremove(from,to);else attemptMove(from,to,false);
});
document.addEventListener("pointercancel",event=>{if(drag&&event.pointerId===drag.pointerId)cleanupDrag();});
window.addEventListener("blur",cleanupDrag);
boardEl.addEventListener("click",event=>{
  if(!suppressClick)return;
  event.preventDefault();event.stopImmediatePropagation();
  suppressClick=false;clearTimeout(clickResetTimer);
},true);

document.addEventListener("keydown",event=>{if(event.key==="Escape")clearPremove();});
boardEl.addEventListener("contextmenu",event=>{if(thinking&&(premove||selected!==null)){event.preventDefault();clearPremove();}});
$("mode3").addEventListener("click",()=>{if(!run?.active&&mode!==3){mode=3;resetIdle();}});
$("mode5").addEventListener("click",()=>{if(!run?.active&&mode!==5){mode=5;resetIdle();}});
$("start-btn").addEventListener("click",startRun);
$("end-btn").addEventListener("click",()=>endRun("stopped"));
document.addEventListener("visibilitychange",()=>{if(run?.active)checkClock();});
window.addEventListener("pagehide",()=>{if(run?.active)endRun("stopped");else clearCallbacks();});
resetIdle();
requireSession(user=>{
  if(unsubscribeProfile){unsubscribeProfile();unsubscribeProfile=null;}
  currentUser=user;sessionReady=true;
  $("account-state").textContent=user?"Playing as "+(user.displayName||"Member"):"Guest challenge";
  $("coin-count").textContent="0";
  if(user){unsubscribeProfile=watchProfile(user.uid,data=>{$("coin-count").textContent=Number(data?.coins)||0;});}
  resetIdle();
});
