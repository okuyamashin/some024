/* 表示言語の切り替え：ブラウザの第一言語が日本語なら日本語、それ以外は英語。
   ?lang=ja / ?lang=en で上書きできる。読み込み時点までにある要素の
   data-en（文字）・data-en-title・data-en-aria-label を英語に差し替える。 */
(()=>{
 const q=new URLSearchParams(location.search).get('lang');
 const pref=(q||(navigator.languages&&navigator.languages[0])||navigator.language||'ja').toLowerCase();
 const en=!pref.startsWith('ja');
 window.SITE_EN=en;
 window.tr=(ja,english)=>en?english:ja;
 document.documentElement.lang=en?'en':'ja';
 if(!en)return;
 for(const e of document.querySelectorAll('[data-en],[data-en-title],[data-en-aria-label],[data-en-placeholder]')){
  const d=e.dataset;
  if(d.en!=null)e.innerHTML=d.en;
  if(d.enTitle!=null)e.title=d.enTitle;
  if(d.enAriaLabel!=null)e.setAttribute('aria-label',d.enAriaLabel);
  if(d.enPlaceholder!=null)e.placeholder=d.enPlaceholder;
 }
})();
