(() => {
  'use strict';
  const help=document.querySelector('.gkhn-languages');
  if(!help) return;
  const summary=help.querySelector('summary'),close=help.querySelector('.gkhn-language-close');
  const dismiss=()=>{help.open=false;summary.focus();};
  close?.addEventListener('click',dismiss);
  help.addEventListener('keydown',e=>{if(e.key==='Escape'&&help.open){e.preventDefault();dismiss();}});
  help.classList.add('gkhn-languages-enhanced');
})();
