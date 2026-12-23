import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, updateProfile, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, runTransaction, onSnapshot, collection, query, where, orderBy, limit, getDocs, deleteDoc } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import {advanceProgress,utcDay,weekStart,progression} from './progression.js?v=1';
import { firebaseConfig } from './firebase-config.js';
export const configured = firebaseConfig.apiKey !== 'PASTE_API_KEY';
export const app = configured ? initializeApp(firebaseConfig) : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export const isGuest = () => sessionStorage.getItem('moonchess.guest') === 'yes';
export const playGuest = () => { sessionStorage.setItem('moonchess.guest','yes'); location.href='index.html'; };
export const leaveGuest = () => sessionStorage.removeItem('moonchess.guest');
export function requireSession(callback) {
  if (!configured) { if (isGuest()) callback(null); else location.replace('auth.html'); return; }
  onAuthStateChanged(auth, user => {
    if (user) { leaveGuest(); callback(user); }
    else if (isGuest()) callback(null);
    else location.replace('auth.html');
  });
}
export async function register(username,email,password) {
  username=username.trim();
  if(!/^[a-zA-Z0-9_]{3,20}$/.test(username)) throw Error('Username must be 3–20 letters, numbers, or underscores.');
  const result=await createUserWithEmailAndPassword(auth,email,password);
  await updateProfile(result.user,{displayName:username});
  await setDoc(doc(db,'users',result.user.uid),{username,email:result.user.email,coins:0,solved:[],failed:[],rating:1000,createdAt:Date.now()});
  leaveGuest(); return result.user;
}
export async function login(email,password) { const r=await signInWithEmailAndPassword(auth,email,password);leaveGuest();return r.user; }
export async function logout() { leaveGuest(); if(auth) await signOut(auth); location.href='auth.html'; }
export async function resetPassword(email) { return sendPasswordResetEmail(auth,email); }
export function watchProfile(uid,callback) { return onSnapshot(doc(db,'users',uid),snap=>callback(snap.exists()?snap.data():{coins:0,solved:[]})); }
// Difficulty is relative to the player's rating before the reward.
export function ratingReward(playerRating,puzzleRating) {
  const diff=Number(puzzleRating)-Number(playerRating);
  return diff<=-25?5:diff>=25?15:10;
}
export async function awardPuzzle(uid,id,puzzleRating,daily=false) {
  const ref=doc(db,'users',uid), key='lichess:'+id;
  const result=await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists()) throw Error('Player profile missing');
    const data=snap.data(), solved=Array.isArray(data.solved)?data.solved:[];
    const failed=Array.isArray(data.failed)?data.failed:[];
    const ratingLocked=failed.includes(key);
    const day=utcDay(), fresh=!solved.includes(key);
    const bonus=daily && (data.dailyDay??-1)<day;
    if(!fresh && !bonus) return {gain:0,coins:0,xp:0,ratingLocked,alreadySolved:true};
    const {progress,xp}=advanceProgress(data,fresh,bonus,day);
    const coins=bonus?25:10;
    const update={coins:(Number(data.coins)||0)+coins,progress,...(bonus?{dailyDay:day}:{})};
    let gain=0;
    if(fresh){
      const currentRating=Number.isFinite(data.rating)?data.rating:1000;
      update.solved=[...solved,key];
      if(!ratingLocked){
        gain=ratingReward(currentRating,puzzleRating);
        update.rating=currentRating+gain;
        update.ratingHistory=history(data,currentRating,update.rating);
      }
    }
    tx.update(ref,update);
    return {gain,coins,xp,ratingLocked,alreadySolved:!fresh};
  });
  if(result.xp) syncLeaderboard(uid).catch(e=>console.warn('Leaderboard sync:',e));
  return result;
}

// A wrong attempt is penalized only once per puzzle per account.
export async function penalizePuzzle(uid,id,puzzleRating) {
  const ref=doc(db,'users',uid), key='lichess:'+id;
  const result=await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists()) throw Error('Player profile missing');
    const data=snap.data(), failed=Array.isArray(data.failed)?data.failed:[];
    if(failed.includes(key)||(Array.isArray(data.solved)&&data.solved.includes(key))) return 0;
    const currentRating=Number.isInteger(data.rating)?data.rating:1000;
    const difference=Number(puzzleRating)-currentRating;
    const loss = difference <= -25 ? 15 : difference >= 25 ? 5 : 10;
    const rating=Math.max(0,currentRating-loss);
    tx.update(ref,{rating,failed:[...failed,key],ratingHistory:history(data,currentRating,rating)});
    return currentRating-rating;
  });
  if(result) syncLeaderboard(uid).catch(e=>console.warn("Leaderboard sync:",e));
  return result;
}

function history(data,oldRating,newRating){
 const previous=Array.isArray(data.ratingHistory)?data.ratingHistory:[];
 return [...(previous.length?previous:[oldRating]),newRating].slice(-500);
}

// Only the opted-in player's public stats are copied; never email, puzzle IDs or private profile details.
export async function syncLeaderboard(uid,join=false){
  const profileRef=doc(db,'users',uid), boardRef=doc(db,'leaderboard',uid);
  return runTransaction(db,async tx=>{
    const board=await tx.get(boardRef);
    if(!join&&!board.exists())return false;
    const profile=await tx.get(profileRef);
    if(!profile.exists())throw Error('Player profile missing');
    const data=profile.data(), p=progression(data), week=weekStart(utcDay());
    const entry={username:data.username,rating:data.rating??1000,xp:p.xp,
      week,weeklyScore:week*1000000+p.weeklySolved};
    if(!board.exists()||Object.keys(entry).some(k=>entry[k]!==board.data()[k])) tx.set(boardRef,entry);
    return true;
  });
}
export async function leaveLeaderboard(uid){await deleteDoc(doc(db,'leaderboard',uid));}
export async function getLeaderboard(weekly=false){
  if(!configured)throw Error('Firebase not configured');
  const ref=collection(db,'leaderboard'), base=weekStart(utcDay())*1000000;
  const q=weekly?query(ref,where('weeklyScore','>=',base+1),where('weeklyScore','<',base+1000000),orderBy('weeklyScore','desc'),limit(50)):query(ref,orderBy('rating','desc'),limit(50));
  return (await getDocs(q)).docs.map(d=>({id:d.id,...d.data(),weeklySolved:d.data().weeklyScore-base}));
}
