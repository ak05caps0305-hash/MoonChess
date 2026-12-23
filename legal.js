/* Shared public legal footer. Add <script defer src="legal.js?v=1"></script>
   to each existing HTML page; no Firebase or tracking scripts are loaded here. */
(function(){
  'use strict';
  function install(){
    if(document.querySelector('.mc-legal-footer'))return;
    if(!Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some(link=>link.getAttribute('href')?.split('?')[0].endsWith('legal.css'))){
      const css=document.createElement('link');css.rel='stylesheet';css.href='legal.css?v=1';document.head.appendChild(css);
    }
    const main=document.querySelector('main')||document.body;
    const footer=document.createElement('footer');footer.className='mc-legal-footer';
    const nav=document.createElement('nav');nav.setAttribute('aria-label','Legal and support');
    [['privacy.html','Privacy Policy'],['terms.html','Terms of Service'],['cookies.html','Cookie Settings'],['licenses.html','Licenses'],['contact.html','Contact'],['account-settings.html','Account Settings']].forEach(([href,label])=>{
      const link=document.createElement('a');link.href=href;link.textContent=label;nav.appendChild(link);
    });
    const copy=document.createElement('small');copy.textContent='© '+new Date().getFullYear()+' MoonChess. Third-party materials retain their own licenses.';
    footer.append(nav,copy);main.appendChild(footer);
    const profileActions=document.querySelector('.profile-actions');
    if(profileActions&&!profileActions.querySelector('a[href="account-settings.html"]')){
      const link=document.createElement('a');link.className='profile-btn';link.href='account-settings.html';link.textContent='Account settings';profileActions.appendChild(link);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
