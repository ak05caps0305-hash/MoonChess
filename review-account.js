// A first solve in Review Mistakes uses the existing Firestore freshReward
// rule. The transaction itself checks that the puzzle was previously failed
// and NEVER changes rating, ratingHistory or failed. No extra rules needed.
import { db, auth, syncLeaderboard } from "./account.js?v=5";
import { doc, runTransaction } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { advanceProgress, utcDay } from "./progression.js?v=1";
import { puzzleKey } from "./review-data.js?v=1";

export function reviewRewardUpdate(data,id,today=utcDay()) {
  const solved=Array.isArray(data.solved)?data.solved:[];
  const failed=Array.isArray(data.failed)?data.failed:[];
  const key=puzzleKey(id);
  // Recheck on the server-backed transaction's current document, not only
  // the cached page state. If the record disappeared, do not award anything.
  if(!failed.includes(key))throw Error("This puzzle is no longer recorded as failed.");
  if(solved.includes(key))return {update:null,result:{gain:0,coins:0,xp:0,alreadySolved:true}};
  const {progress,xp}=advanceProgress(data,true,false,today);
  return {
    update:{coins:(Number(data.coins)||0)+10,solved:[...solved,key],progress},
    result:{gain:0,coins:10,xp,alreadySolved:false}
  };
}

export async function awardReviewSolve(uid,id) {
  if(auth?.currentUser?.uid!==uid)throw Error("Sign in to save this review.");
  const ref=doc(db,"users",uid);
  const result=await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists())throw Error("Player profile missing.");
    if(auth?.currentUser?.uid!==uid)throw Error("Your account changed.");
    const {update,result}=reviewRewardUpdate(snap.data(),id);
    if(update)tx.update(ref,update);
    return result;
  });
  if(result.xp)syncLeaderboard(uid).catch(e=>console.warn("Review leaderboard sync:",e));
  return result;
}
