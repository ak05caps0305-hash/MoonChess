"use strict";
import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { auth, isGuest, watchProfile } from "./account.js?v=5";
import { awardReviewSolve } from "./review-account.js?v=1";
import { puzzleKey, reviewStats, chooseReview } from "./review-data.js?v=1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {renderProgress} from "./progression.js?v=1";
let reviewMode="needs";
function initialPuzzle(){return chooseReview(failedSet,solvedSet,poolByKey,reviewMode);}
const FILES = "abcdefgh";
const PIECE_NAMES = {k:"king",q:"queen",r:"rook",b:"bishop",n:"knight",p:"pawn"};
let currentUser = null;
let sessionReady = false;
let unsubscribeProfile = null;
let rewardBusy = false;

const boardEl = document.getElementById("board");
const countEl = document.getElementById("puzzle-count");
const titleEl = document.getElementById("puzzle-title");
const statusEl = document.getElementById("status");
const coinEl = document.getElementById("coin-count");
const hintBtn = document.getElementById("hint-btn");
const restartBtn = document.getElementById("restart-btn");
const nextBtn = document.getElementById("next-btn");
const soundBtn = document.getElementById("sound-btn");
const overlay=document.getElementById("result-overlay"),resultRating=document.getElementById("result-rating"),resultReward=document.getElementById("result-reward");
const resultNext=document.getElementById("result-next"),resultReplay=document.getElementById("result-replay"),retryReward=document.getElementById("retry-reward"),cancelPremoveBtn=document.getElementById("cancel-premove");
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


let coins = 0;
let playerRating = 1000;
const failedSet = new Set();
let profileLoaded=false;
const solvedSet = new Set();
const $=id=>document.getElementById(id);
function applyProfile(data) {
  renderProgress($("puzzle-progression"),data);
  coins = Math.max(0, Number(data?.coins) || 0);
  playerRating = Number.isFinite(data?.rating) ? data.rating : 1000;
  failedSet.clear();
  for(const id of Array.isArray(data?.failed)?data.failed:[])failedSet.add(id);
  solvedSet.clear();
  for(const id of Array.isArray(data?.solved)?data.solved:[])solvedSet.add(id);
  updateCoins();updateRatingInfo();renderReviewStats();updateControls();
}
function finishInitialLoad(){
  if(!profileLoaded||sessionReady)return;
  sessionReady=true;
  loadPuzzle(initialPuzzle());
}
function enterSession(user) {
  if(unsubscribeProfile){unsubscribeProfile();unsubscribeProfile=null;}
  cleanupDrag();runId++;premove=null;selected=null;thinking=false;solved=false;puzzle=null;chess=null;
  currentUser=user;sessionReady=false;profileLoaded=false;rewardBusy=false;
  solvedSet.clear();failedSet.clear();coins=0;playerRating=1000;reviewMode="needs";
  overlay.hidden=true;boardEl.inert=false;boardEl.replaceChildren();
  $("review-game").hidden=true;$("review-empty").hidden=false;
  $("review-empty-title").textContent="Loading your mistakes…";
  $("review-empty-message").textContent="Checking your puzzle history.";
  $("review-stats").hidden=true;$("review-toolbar").hidden=true;$("review-detail").hidden=true;
  $("review-signin").hidden=true;$("review-all-empty").hidden=true;
  updateCoins();showRatingFeedback("",0);
  if(user){
    $("account-state").textContent="Playing as "+(user.displayName||"Member");
    const uid=user.uid;
    unsubscribeProfile=watchProfile(uid,data=>{
      if(currentUser?.uid!==uid)return;
      applyProfile(data);
      if(!profileLoaded){profileLoaded=true;finishInitialLoad();}
    });
  }else{
    $("account-state").textContent="Guest · Sign in to review saved mistakes";
    profileLoaded=true;finishInitialLoad();
  }
  updateControls();
}
const pools = [
  ...MOONCHESS_MATEIN1.map(p=>({...p,mate:1})),
  ...MOONCHESS_MATEIN2.map(p=>({...p,mate:2})),
  ...MOONCHESS_MATEIN3.map(p=>({...p,mate:3}))
];
const poolByKey = new Map(pools.map(p=>[puzzleKey(p.id),p]));
let puzzle=null,chess=null,playerColor="w",step=0,selected=null,hintSquare=null,premove=null,lastMove=[],solved=false,thinking=false,runId=0,drag=null,suppressClick=false,clickResetTimer=null;
function sqIndex(name){return(8-Number(name[1]))*8+FILES.indexOf(name[0]);}
function sqName(i){return FILES[i%8]+(8-Math.floor(i/8));}
function setStatus(message,type=""){statusEl.textContent=message;statusEl.className=type;}
function updateCoins(){coinEl.textContent=coins;}
function stats(){return reviewStats(failedSet,solvedSet,poolByKey);}
function renderReviewStats(){
  if(!currentUser)return;
  const s=stats();
  $("review-stats").hidden=false;$("review-toolbar").hidden=false;$("review-detail").hidden=false;
  $("missed-count").textContent=s.missed.toLocaleString();
  $("remaining-count").textContent=s.remaining.toLocaleString();
  $("corrected-count").textContent=s.corrected.toLocaleString();
  $("accuracy-count").textContent=s.firstTry===null?"—":s.firstTry+"%";
  $("review-progress-label").textContent=s.corrected+" of "+s.missed;
  $("review-progress").value=s.correctedPercent;
  $("review-needs").setAttribute("aria-pressed",String(reviewMode==="needs"));
  $("review-all").setAttribute("aria-pressed",String(reviewMode==="all"));
  $("review-detail").textContent="First-try success uses distinct puzzles recorded as solved without a recorded mistake, not every move or retry."+
    (s.unavailableRemaining?" "+s.unavailableRemaining+" missed puzzle(s) are not currently in the library.":"");
  countEl.textContent=(reviewMode==="needs"?s.availableRemaining+" to review":s.available+" missed puzzles")+" · Unrated";
}
function updateRatingInfo(){
  $("elo-number").textContent=playerRating;
  if(!puzzle){$("rating-info").textContent="";return;}
  $("rating-info").textContent="Difficulty: "+puzzle.rating+" · Unrated"+(solvedSet.has(puzzleKey(puzzle.id))?" · Already corrected":"");
}
function updateControls(){
  const blocked=!sessionReady||rewardBusy;
  hintBtn.disabled=blocked||!puzzle||solved||thinking;
  restartBtn.disabled=blocked||!puzzle;nextBtn.disabled=blocked||!puzzle;
  resultNext.disabled=blocked;resultReplay.disabled=blocked;
  retryReward.disabled=rewardBusy;cancelPremoveBtn.hidden=!premove;
  $("review-needs").disabled=blocked;$("review-all").disabled=blocked;
  boardEl.setAttribute("aria-disabled",String(blocked||solved||!puzzle));
}
function showRatingFeedback(){
  $("elo-display").classList.remove("elo-win","elo-loss");
  $("elo-change").textContent="No ELO changes";
}
function recordWrongMove(){setStatus("Not quite — keep trying. Your ELO is unchanged.","bad");}

function pieceAt(index) {
  const piece=chess.get(sqName(index));
  return piece ? {color:piece.color,type:piece.type} : null;
}
function playUci(uci) {
  try { return chess.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]||"q"}); }
  catch { return null; }
}
function showTurn(){
  setStatus((playerColor==="w"?"White":"Black")+" to move. Find the mate in "+puzzle.mate+". No ELO changes.");
}
function showEmpty(){
  $("review-game").hidden=true;$("review-empty").hidden=false;
  const title=$("review-empty-title"),msg=$("review-empty-message");
  $("review-signin").hidden=!!currentUser;$("review-all-empty").hidden=true;
  if(!currentUser){title.textContent="Sign in to review your mistakes";msg.textContent="Your missed puzzles are saved with your MoonChess account.";return;}
  const s=stats();
  if(!pools.length){title.textContent="Puzzle library unavailable";msg.textContent="Refresh the page or visit Puzzles.";return;}
  if(!s.missed){title.textContent="No recorded mistakes yet";msg.textContent="Play rated puzzles. Any missed puzzle will appear here automatically.";return;}
  if(reviewMode==="needs"&&s.remaining===0){title.textContent="All mistakes corrected!";msg.textContent="You've solved all "+s.missed+" recorded missed puzzles."; }
  else if(reviewMode==="needs"){title.textContent="No reviewable unsolved mistakes";msg.textContent="Some of your missed puzzle IDs may no longer be in the current library.";}
  else{title.textContent="No missed puzzles available";msg.textContent="Your saved puzzle IDs may not be in the current library.";}
  $("review-all-empty").hidden=reviewMode==="all"||s.available===0;
}
function loadPuzzle(newPuzzle){
  cleanupDrag();runId++;premove=null;selected=null;hintSquare=null;lastMove=[];solved=false;thinking=false;
  overlay.hidden=true;boardEl.inert=false;retryReward.hidden=true;
  renderReviewStats();
  if(!newPuzzle){puzzle=null;chess=null;boardEl.replaceChildren();showEmpty();updateControls();return;}
  puzzle=newPuzzle;
  try{chess=new Chess(puzzle.fen);}
  catch(e){console.error("Bad puzzle FEN",puzzle.id,e);puzzle=null;chess=null;showEmpty();$("review-empty-title").textContent="This puzzle could not load";$("review-empty-message").textContent="Choose a review filter or return to Puzzles.";updateControls();return;}
  $("review-empty").hidden=true;$("review-game").hidden=false;
  playerColor=chess.turn();step=0;showRatingFeedback();titleEl.textContent="Mate in "+puzzle.mate;
  updateRatingInfo();nextBtn.classList.remove("primary");showTurn();renderBoard();updateControls();
}

function renderBoard() {
  if (!chess) return;
  boardEl.replaceChildren();
  const flipped=playerColor==="b";
  const destinations=selected!==null&&!thinking&&!solved?chess.moves({square:sqName(selected),verbose:true}):[];
  for(let display=0;display<64;display++) {
    const i=flipped ? 63-display : display;
    const row=Math.floor(i/8),col=i%8;
    const square=document.createElement("button");
    square.type="button"; square.dataset.index=i;
    square.className="sq "+((row+col)%2===0?"light":"dark");
    if(selected===i) square.classList.add("selected");
    if(hintSquare===i) square.classList.add("hint");
    if(lastMove.includes(i)) square.classList.add("last");
    if(premove && (premove.from===i||premove.to===i))square.classList.add("premove");
    if(drag?.moved && drag.from===i)square.classList.add("dragging");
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
function showCorrect(){
  overlay.hidden=false;boardEl.inert=true;
  retryReward.hidden=true;
  resultRating.textContent="Checkmate!";
  resultReward.textContent="";
  updateControls();
}
function focusResult(){if(!overlay.hidden&&!resultNext.disabled)resultNext.focus({preventScroll:true});}
function completePuzzle(){
  playSound("mate");
  solved=true;thinking=false;premove=null;selected=null;cleanupDrag();renderBoard();showCorrect();
  nextBtn.classList.add("primary");void savePuzzleReward();
}
async function savePuzzleReward(){
  if(!currentUser||!puzzle||!solved||rewardBusy)return;
  const key=puzzleKey(puzzle.id),uid=currentUser.uid,token=runId;
  if(solvedSet.has(key)){
    resultRating.textContent="+0 ELO · Already corrected";
    resultReward.textContent="Practice complete. No repeat rewards.";
    setStatus("Checkmate! Practice complete.","good");focusResult();return;
  }
  rewardBusy=true;retryReward.hidden=true;updateControls();
  resultRating.textContent="Saving result…";resultReward.textContent="";
  setStatus("Checkmate! Saving your review…","good");
  try{
    const awarded=await awardReviewSolve(uid,puzzle.id);
    if(token!==runId||currentUser?.uid!==uid)return;
    solvedSet.add(key);renderReviewStats();updateRatingInfo();
    resultRating.textContent=awarded.alreadySolved?"+0 ELO · Already corrected":"+0 ELO · Mistake corrected!";
    resultReward.textContent=awarded.coins?"+"+awarded.coins+" MoonCoins · +"+awarded.xp+" XP":"Practice complete. No repeat rewards.";
    setStatus("Checkmate! Review complete.","good");
  }catch(error){
    if(token!==runId||currentUser?.uid!==uid)return;
    console.error("Review could not be saved",error);
    resultRating.textContent="Correct! Review not saved";
    resultReward.textContent="Check your connection, then retry saving.";
    retryReward.hidden=false;setStatus("Checkmate! Review couldn't be saved.","bad");
  }finally{
    if(currentUser?.uid===uid){rewardBusy=false;updateControls();if(token===runId)focusResult();}
  }
}
function inputBlocked(){return !sessionReady||!chess||solved||rewardBusy;}

function clearPremove(){
  if(!premove&&!(thinking&&selected!==null))return;
  premove=null;selected=null;
  if(thinking)setStatus("Opponent is responding… Premove canceled.");
  updateControls();renderBoard();
}
function queuePremove(from,to){
  if(!thinking||inputBlocked()||from===to||pieceAt(from)?.color!==playerColor)return;
  premove={from,to};selected=null;hintSquare=null;
  setStatus("Premove queued: "+sqName(from)+" → "+sqName(to)+".");
  renderBoard();updateControls();
}
function handleSquareClick(index){
  if(inputBlocked())return;
  const own=pieceAt(index)?.color===playerColor;
  if(selected===null){
    if(own){premove=null;selected=index;hintSquare=null;renderBoard();updateControls();}
    else if(thinking&&premove)clearPremove();
    return;
  }
  if(selected===index){selected=null;renderBoard();return;}
  if(own){premove=null;selected=index;renderBoard();updateControls();return;}
  const from=selected;
  if(thinking){queuePremove(from,index);return;}
  attemptMove(from,index,false);
}
function attemptMove(fromIndex,toIndex,queued=false){
  if(inputBlocked()||thinking)return;
  const from=sqName(fromIndex),to=sqName(toIndex),attempt=from+to,expected=puzzle.moves[step];
  const legal=pieceAt(fromIndex)?.color===playerColor?chess.moves({square:from,verbose:true}).filter(m=>m.to===to):[];
  selected=null;hintSquare=null;
  if(!legal.length){
    setStatus(queued?"Premove canceled: not legal after the reply.":"Illegal move — try a different square.","bad");
    renderBoard();return;
  }
  const chosen=legal.find(m=>m.promotion===(expected?.[4]||"q"))||legal[0];
  const uci=attempt+(chosen.promotion||"");
  const moved=playUci(uci);
  if(!moved){setStatus("Could not play this move. Try again.","bad");renderBoard();return;}
  // An alternative move that actually mates is a correct solution.
  if(chess.isCheckmate()){
    lastMove=[fromIndex,toIndex];completePuzzle();return;
  }
  if(!expected||attempt!==expected.slice(0,4)){
    chess.undo();
    playSound("error");recordWrongMove();
    boardEl.classList.remove("shake");void boardEl.offsetWidth;boardEl.classList.add("shake");
    renderBoard();return;
  }
  playSound(moved.isCapture()||moved.isEnPassant()?"capture":chess.isCheck()?"check":"move");
  lastMove=[fromIndex,toIndex];step++;
  if(step>=puzzle.moves.length){
    setStatus("Puzzle data error: final position is not checkmate.","bad");
    renderBoard();return;
  }
  thinking=true;
  setStatus("Good move! Opponent responding — queue your next move now.","good");
  renderBoard();updateControls();
  const thisRun=runId;
  setTimeout(()=>{
    if(thisRun!==runId)return;
    const reply=puzzle.moves[step],opponentMove=playUci(reply);
    if(!opponentMove){
      thinking=false;premove=null;selected=null;
      setStatus("Opponent move error. Try Next puzzle.","bad");
      renderBoard();updateControls();return;
    }
    playSound(opponentMove.isCapture()||opponentMove.isEnPassant()?"capture":chess.isCheck()?"check":"move");
    lastMove=[sqIndex(reply.slice(0,2)),sqIndex(reply.slice(2,4))];
    step++;thinking=false;
    const queued=premove;premove=null;
    if(selected!==null&&pieceAt(selected)?.color!==playerColor)selected=null;
    showTurn();renderBoard();updateControls();
    if(queued)attemptMove(queued.from,queued.to,true);
  },500);
}
hintBtn.addEventListener("click",()=>{
  if(inputBlocked()||thinking||!puzzle)return;
  const move=puzzle.moves[step];if(!move)return;
  hintSquare=sqIndex(move.slice(0,2));
  setStatus("Hint: Move the highlighted piece.");renderBoard();
});
function replayPuzzle(){if(puzzle&&!rewardBusy)loadPuzzle(puzzle);}
function goNext(){
  if(!sessionReady||rewardBusy)return;
  loadPuzzle(chooseReview(failedSet,solvedSet,poolByKey,reviewMode,puzzle?puzzleKey(puzzle.id):null));
}
function setReviewMode(mode){if(!sessionReady||rewardBusy||!currentUser)return;reviewMode=mode;loadPuzzle(initialPuzzle());}
$("review-needs").addEventListener("click",()=>setReviewMode("needs"));
$("review-all").addEventListener("click",()=>setReviewMode("all"));
$("review-all-empty").addEventListener("click",()=>setReviewMode("all"));
restartBtn.addEventListener("click",replayPuzzle);
nextBtn.addEventListener("click",goNext);
resultReplay.addEventListener("click",replayPuzzle);
resultNext.addEventListener("click",goNext);
retryReward.addEventListener("click",()=>void savePuzzleReward());

cancelPremoveBtn.addEventListener("click",clearPremove);
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&thinking)clearPremove();});
boardEl.addEventListener("contextmenu",event=>{if(thinking&&(premove||selected!==null)){event.preventDefault();clearPremove();}});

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
  if(inputBlocked()||drag||!event.isPrimary||event.button!==0)return;
  const square=event.target.closest(".sq");
  if(!square||!square.querySelector(".piece"))return;
  const from=Number(square.dataset.index),piece=pieceAt(from);
  if(!piece||piece.color!==playerColor)return;
  if(thinking&&premove){premove=null;boardEl.querySelectorAll(".premove").forEach(sq=>sq.classList.remove("premove"));updateControls();}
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
  if(to===null||to===from)return;
  if(inputBlocked())return;
  if(thinking)queuePremove(from,to);else attemptMove(from,to,false);
});
document.addEventListener("pointercancel",event=>{if(drag&&event.pointerId===drag.pointerId)cleanupDrag();});
window.addEventListener("blur",cleanupDrag);
boardEl.addEventListener("click",event=>{
  if(!suppressClick)return;
  event.preventDefault();event.stopImmediatePropagation();
  suppressClick=false;clearTimeout(clickResetTimer);
},true);
updateCoins();updateControls();
if (!pools.length) setStatus("No puzzles found. Check mate1.js, mate2.js, and mate3.js.","bad");
onAuthStateChanged(auth, user => {
  if (!user && !isGuest()) {
    location.replace("auth.html");
    return;
  }
  enterSession(user);
}, error => {
  console.error("Authentication failed", error);
  $("review-empty-title").textContent="Could not verify your account";$("review-empty-message").textContent="Please refresh the page or sign in again.";$("review-signin").hidden=false;
});
