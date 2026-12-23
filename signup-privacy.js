/*
 * For the existing MoonChess auth.html only. No external data collection.
 * Adds neutral age screening before signup/guest entry in the expected auth form.
 * This is a front-end screen, not server-side age verification.
 */
(function(){
  "use strict";
  const $=id=>document.getElementById(id);
  function install(){
    const form=$("auth-form"), usernameWrap=$("username-wrap"), username=$("username"),
      email=$("email"), passwordWrap=$("password-wrap"), password=$("password"),
      guest=$("guest"), submit=$("submit"), status=$("message");
    if(!form||!usernameWrap||!username||!email||!passwordWrap||!password||!guest||!submit||!status){
      console.warn("MoonChess signup privacy: expected auth form not found. Review your current auth.html before deploying.");
      return;
    }
    const emailLabel=form.querySelector('label[for="email"]');
    if(!emailLabel)return;
    let blocked=false, guestAllowed=false;
    try{blocked=sessionStorage.getItem("moonchess.age-screen.v1")==="blocked";}catch{}
    function setMessage(text){status.textContent=text;}
    function makePanel(kind){
      const el=document.createElement("div");el.className="mc-age-panel";el.hidden=true;
      const label=document.createElement("label");label.htmlFor="mc-"+kind+"-age";label.textContent="Select your age range";
      const select=document.createElement("select");select.id=label.htmlFor;
      for(const [value,labelText] of [["","Select an age range"],["under13","12 or younger"],["13to17","13–17"],["18plus","18 or older"]]){
        const option=document.createElement("option");option.value=value;option.textContent=labelText;select.appendChild(option);
      }
      const agreement=document.createElement("label");agreement.className="mc-age-accept";agreement.hidden=true;
      const check=document.createElement("input");check.type="checkbox";
      const span=document.createElement("span");span.append("I agree to the ");
      const terms=document.createElement("a");terms.href="terms.html";terms.textContent="Terms of Service";terms.target="_blank";terms.rel="noopener";
      const privacy=document.createElement("a");privacy.href="privacy.html";privacy.textContent="Privacy Policy";privacy.target="_blank";privacy.rel="noopener";
      span.append(terms," and have read the ",privacy,".");agreement.append(check,span);el.append(label,select,agreement);
      return {el,select,agreement,check};
    }
    const signup=makePanel("signup"),guestPanel=makePanel("guest");
    form.insertBefore(signup.el,usernameWrap);guest.after(guestPanel.el);
    const continueBtn=document.createElement("button");continueBtn.type="button";continueBtn.className="mc-legal-btn primary";continueBtn.textContent="Continue as guest";continueBtn.disabled=true;guestPanel.el.appendChild(continueBtn);
    function eligible(value){return value==="13to17"||value==="18plus";}
    function isSignup(){return !usernameWrap.hidden;}
    function lock(){
      blocked=true;guestAllowed=false;
      try{sessionStorage.setItem("moonchess.age-screen.v1","blocked");}catch{}
      username.value="";email.value="";password.value="";
      sync();
      setMessage("MoonChess is not available to users under 13. Please do not provide personal information.");
    }
    function sync(){
      const signupMode=isSignup(), allowed=eligible(signup.select.value);
      signup.el.hidden=!signupMode||blocked;
      signup.agreement.hidden=!allowed||blocked;
      const hideFields=blocked||(signupMode&&!allowed);
      for(const el of [usernameWrap,emailLabel,email,passwordWrap])el.style.display=hideFields?"none":"";
      username.disabled=hideFields;email.disabled=hideFields;password.disabled=hideFields;
      // Do not override the existing form's busy state. Guard submission independently.
      if(blocked){submit.disabled=true;guest.disabled=true;guestPanel.el.hidden=true;}
      if(blocked)setMessage("MoonChess is not available to users under 13. Please do not provide personal information.");
    }
    signup.select.addEventListener("change",()=>{
      signup.check.checked=false;
      if(signup.select.value==="under13")lock();else sync();
    });
    // A capture handler runs before the existing auth module's submit handler.
    form.addEventListener("submit",event=>{
      if(!blocked&&(!isSignup()||(eligible(signup.select.value)&&signup.check.checked)))return;
      event.preventDefault();event.stopImmediatePropagation();
      setMessage(blocked?"MoonChess is not available to users under 13.":"Please select your age range and agree to the terms before creating an account.");
    },true);
    guest.addEventListener("click",event=>{
      if(!blocked&&guestAllowed){guestAllowed=false;return;}
      event.preventDefault();event.stopImmediatePropagation();
      if(blocked){sync();return;}
      guestPanel.el.hidden=false;guestPanel.select.focus();
    },true);
    function guestSync(){
      const allowed=eligible(guestPanel.select.value);
      guestPanel.agreement.hidden=!allowed;
      continueBtn.disabled=blocked||!allowed||!guestPanel.check.checked;
    }
    guestPanel.select.addEventListener("change",()=>{
      guestPanel.check.checked=false;
      if(guestPanel.select.value==="under13")lock();else guestSync();
    });
    guestPanel.check.addEventListener("change",guestSync);
    continueBtn.addEventListener("click",()=>{
      if(blocked||!eligible(guestPanel.select.value)||!guestPanel.check.checked)return;
      guestAllowed=true;guest.click();guestAllowed=false;
    });
    const observer=new MutationObserver(sync);
    observer.observe(usernameWrap,{attributes:true,attributeFilter:["hidden"]});
    form.addEventListener("reset",()=>queueMicrotask(sync));
    sync();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install,{once:true});else install();
})();
