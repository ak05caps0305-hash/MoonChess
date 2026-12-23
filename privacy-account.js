import { auth, db } from "./account.js?v=5";
import {
  onAuthStateChanged, EmailAuthProvider, reauthenticateWithCredential, deleteUser
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc, getDocFromServer, writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
const $=id=>document.getElementById(id);
let busy=false, completed=false, current=null;
const form=$("delete-form"), password=$("delete-password"), confirmation=$("delete-confirm");
const deleteBtn=$("delete-account"), exportBtn=$("export-data");
function message(id,text,kind=""){
  const el=$(id);el.textContent=text;el.className="mc-legal-status"+(kind?" "+kind:"");
}
function updateButtons(){
  deleteBtn.disabled=busy||!current||!password.value||confirmation.value!=="DELETE";
  exportBtn.disabled=busy||!current;
  password.disabled=busy;confirmation.disabled=busy;
}
function render(user){
  current=user;
  if(busy)return;
  $("account-controls").hidden=!user||completed;
  $("account-guest").hidden=!!user||completed;
  $("account-deleted").hidden=!completed;
  if(completed){
    message("account-status","Account deletion completed.","success");
  }else if(user){
    $("account-name").textContent="Username: "+(user.displayName||"MoonChess player");
    $("account-email").textContent="Email: "+(user.email||"Not available");
    message("account-status","Signed in.");
  }else message("account-status","You are not signed in.");
  updateButtons();
}
function ensureSameAccount(user){
  if(!user||auth?.currentUser?.uid!==user.uid)throw Error("Your sign-in changed. Sign in again before continuing.");
}
function clearLocal(uid){
  // Remove only data for the deleted account on this device, not other users.
  try {
    for(let i=localStorage.length-1;i>=0;i--){
      const key=localStorage.key(i);
      if(key==="moonchess.pendingFailure.v1."+uid||key?.startsWith("moonchess.rush.best.v1."+uid+"."))localStorage.removeItem(key);
    }
  }catch{}
  try{sessionStorage.removeItem("moonchess.guest");}catch{}
}
function friendly(err){
  return ({
    "auth/wrong-password":"Incorrect password. Please try again.",
    "auth/invalid-credential":"Incorrect password or expired sign-in. Please try again.",
    "auth/requires-recent-login":"Please enter your password again to confirm your identity.",
    "auth/network-request-failed":"Connection interrupted. Check your connection and retry.",
    "auth/too-many-requests":"Too many attempts. Wait a little before trying again.",
    "permission-denied":"The database rejected the request. Contact MoonChess Support.",
    "unavailable":"The service is temporarily unavailable. Try again with a stable connection."
  })[err?.code]||"The request could not be completed. Try again or contact support.";
}
for(const input of [password,confirmation])input.addEventListener("input",updateButtons);
function downloadJson(data){
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob), link=document.createElement("a");
  link.href=url;link.download="moonchess-account-data.json";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
exportBtn.addEventListener("click",async()=>{
  if(busy||!current)return;
  const user=current;busy=true;updateButtons();
  message("account-status","Preparing your account data…");
  try{
    ensureSameAccount(user);
    const [profile,board]=await Promise.all([
      getDocFromServer(doc(db,"users",user.uid)),getDocFromServer(doc(db,"leaderboard",user.uid))
    ]);
    ensureSameAccount(user);
    downloadJson({
      exportedAt:new Date().toISOString(),account:{uid:user.uid,username:user.displayName,email:user.email},
      profile:profile.exists()?profile.data():null,leaderboard:board.exists()?board.data():null
    });
    message("account-status","Your account data download is ready.","success");
  }catch(err){message("account-status",friendly(err),"error");}
  finally{busy=false;current=auth?.currentUser||null;if(!current)render(null);else updateButtons();}
});
form.addEventListener("submit",async e=>{
  e.preventDefault();
  if(busy||!current||confirmation.value!=="DELETE"||!password.value)return;
  if(!current.email){message("delete-status","This account cannot be confirmed with an email and password. Contact support.","error");return;}
  if(!navigator.onLine){message("delete-status","You appear to be offline. Connect to the internet before deleting your account.","error");return;}
  const user=current, credential=EmailAuthProvider.credential(user.email,password.value);
  password.value="";confirmation.value="";busy=true;updateButtons();
  let profileDeleted=false;
  message("delete-status","Confirming your password…");
  try{
    ensureSameAccount(user);
    await reauthenticateWithCredential(user,credential);
    await user.getIdToken(true);
    ensureSameAccount(user);
    message("delete-status","Removing your profile and leaderboard entry… Please keep this page open.");
    // Atomic within Firestore. The Firebase Authentication deletion is a separate step.
    const batch=writeBatch(db);
    batch.delete(doc(db,"users",user.uid));
    batch.delete(doc(db,"leaderboard",user.uid));
    await batch.commit();
    profileDeleted=true;
    message("delete-status","Removing your sign-in account…");
    ensureSameAccount(user);
    await deleteUser(user);
    clearLocal(user.uid);
    completed=true;
  }catch(err){
    message("delete-status",profileDeleted
      ?"Your active profile and leaderboard entry were removed, but the sign-in account could not be confirmed as deleted. Please retry deletion while signed in or contact support."
      :friendly(err)+" If the request was interrupted, retry or contact support to confirm the result.","error");
    if(!auth?.currentUser)message("account-status","Your sign-in ended during the request. Contact support if deletion was not confirmed.","error");
  }finally{
    busy=false;
    current=auth?.currentUser||null;
    if(completed)render(null);
    else if(!current){$("account-controls").hidden=true;$("account-guest").hidden=false;}
    updateButtons();
  }
});
window.addEventListener("beforeunload",e=>{if(busy){e.preventDefault();e.returnValue="";}});
if(auth&&db){
  onAuthStateChanged(auth,render,()=>{
    message("account-status","Account service could not be reached. Contact support if the problem persists.","error");
  });
}else message("account-status","Account service is not configured. Contact support.","error");
