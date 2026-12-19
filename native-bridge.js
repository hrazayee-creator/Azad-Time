/* AZA native bridge (Android app via Capacitor).
   Loaded after the main script. In a normal browser / PWA this file does nothing. */
(function(){
 'use strict';
 var C=window.Capacitor;
 if(!C||typeof C.isNativePlatform!=='function'||!C.isNativePlatform())return;

 var AzaNative=C.registerPlugin('AzaNative');
 var FS=C.registerPlugin('Filesystem');
 var Share=C.registerPlugin('Share');
 var AppPlugin=C.registerPlugin('App');
 var StatusBar=C.registerPlugin('StatusBar');

 var BACKUP_DIR='AZA-Backup', EXPORT_DIR='AZA-Export';
 var folderLabel='Documents/'+BACKUP_DIR;
 window.__azaNative=true;

 /* ---------- helpers ---------- */
 function t(msg){try{toast(msg)}catch(e){console.log(msg)}}
 function blobToBase64(blob){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(String(r.result).split(',')[1]||'')};r.onerror=function(){rej(r.error)};r.readAsDataURL(blob)})}
 function safeName(n){return String(n||'file').replace(/[\\/:*?"<>|]+/g,'_')}
 function isCancel(e){var c=String(e&&(e.code||e.errorMessage||'')),m=String(e&&e.message||'');return /^(5|10|13)$/.test(c)||/cancel/i.test(m)}

 /* Write a text/base64 file into a public folder; falls back to the app's external dir. */
 async function writeFileSmart(dir,name,data,isBase64){
  var opts={path:dir+'/'+name,data:data,recursive:true};
  if(!isBase64)opts.encoding='utf8';
  try{await FS.requestPermissions()}catch(e){}
  try{var r=await FS.writeFile(Object.assign({directory:'DOCUMENTS'},opts));folderLabel='Documents/'+dir;return {uri:r.uri,directory:'DOCUMENTS'}}
  catch(e1){console.warn('Documents write failed',e1);
   var r2=await FS.writeFile(Object.assign({directory:'EXTERNAL'},opts));folderLabel='Android/data/…/files/'+dir;return {uri:r2.uri,directory:'EXTERNAL'}}
 }

 /* ---------- service worker is unnecessary inside the app ---------- */
 try{if(window.ServiceWorkerContainer&&ServiceWorkerContainer.prototype){ServiceWorkerContainer.prototype.register=function(){return new Promise(function(){})}}}catch(e){}

 /* ---------- styles: hide web-only install section ---------- */
 var st=document.createElement('style');st.textContent='#installFold{display:none!important}';document.head.appendChild(st);

 /* ---------- biometric (fingerprint / face / device PIN) ---------- */
 window.__azaBioAvail=false;
 window.biometricSupported=function(){return window.__azaBioAvail===true};
 window.biometricPlatformReady=async function(){return window.__azaBioAvail===true};
 window.azaBioAssert=async function(){
  try{await AzaNative.authenticate({title:'ورود به AZA',subtitle:'اثر انگشت یا قفل صفحه گوشی را تأیید کن'});return true}
  catch(e){if(isCancel(e)){var err=new Error('cancelled');err.name='NotAllowedError';throw err}throw e}
 };
 window.enableBiometricLogin=async function(){
  var p=document.getElementById('oldPassword').value;
  if(p!==credentials.password){alert('رمز عبور فعلی درست نیست. برای فعال‌سازی، رمز عبور فعلی را وارد کن.');return}
  if(!window.__azaBioAvail){alert('روی این گوشی اثر انگشت یا قفل صفحه فعال نیست. ابتدا از تنظیمات گوشی یک اثر انگشت یا PIN تعریف کن.');return}
  try{
   await AzaNative.authenticate({title:'فعال‌سازی ورود با اثر انگشت',subtitle:'برای تأیید، اثر انگشت یا قفل صفحه را وارد کن'});
   localStorage.setItem(BIO_KEY,'native');
   document.getElementById('oldPassword').value='';
   refreshBiometricUI();toast('ورود با اثر انگشت فعال شد.');
  }catch(e){if(isCancel(e))toast('فعال‌سازی لغو شد.');else alert('فعال‌سازی انجام نشد. اثر انگشت یا قفل صفحه گوشی را بررسی کن.')}
 };
 (async function(){
  try{var s=await AzaNative.biometricStatus();window.__azaBioAvail=!!(s&&s.available)}catch(e){window.__azaBioAvail=false}
  try{refreshBiometricUI()}catch(e){}
 })();

 /* ---------- backup folder: Documents/AZA-Backup (no picker needed) ---------- */
 window.azaFolderSupported=function(){return true};
 window.azaFolderHandle=async function(){return {native:true,name:folderLabel}};
 window.azaWriteBackupToFolder=async function(payload){
  azaFolderError='';
  try{
   var text=JSON.stringify(payload,null,2),name=azaBackupFilename();
   var w=await writeFileSmart(BACKUP_DIR,name,text,false);
   var info=await FS.stat({path:BACKUP_DIR+'/'+name,directory:w.directory});
   if(!info||Number(info.size)<text.length)throw new Error('Backup file verification failed');
   try{
    var l=await FS.readdir({path:BACKUP_DIR,directory:w.directory});
    var names=(l.files||[]).map(function(f){return typeof f==='string'?f:f.name}).filter(function(n){return /^AZA_Backup_.*\.json$/.test(n)&&!/^AZA_Backup_v/.test(n)}).sort();
    var extra=names.slice(0,Math.max(0,names.length-30));
    for(var i=0;i<extra.length;i++){await FS.deleteFile({path:BACKUP_DIR+'/'+extra[i],directory:w.directory}).catch(function(){})}
   }catch(e){}
   try{localStorage.setItem('aza_last_folder_backup',new Date().toISOString())}catch(e){}
   return true;
  }catch(err){console.warn('Native backup failed',err);azaFolderError='permission';return false}
 };
 window.chooseBackupFolder=async function(){
  var ok=await azaWriteBackupToFolder(azaBackupPayload(),true);
  if(ok)toast('پشتیبان در «'+folderLabel+'» ذخیره شد.');else alert('نوشتن در حافظه گوشی انجام نشد. مجوز ذخیره‌سازی برنامه را در تنظیمات گوشی بررسی کن.');
  refreshBackupFolderUI();
 };
 window.clearBackupFolder=function(){};
 window.refreshBackupFolderUI=async function(){
  var el=document.getElementById('backupFolderStatus');if(!el)return;
  var last='';try{var tt=localStorage.getItem('aza_last_folder_backup');if(tt)last=' · آخرین ذخیره: '+new Date(tt).toLocaleString('fa-IR')}catch(e){}
  el.className='bio-status ok';el.textContent='✓ پشتیبان خودکار با هر ورود و هنگام خروج در «'+folderLabel+'» روی حافظه گوشی ذخیره می‌شود'+last;
  var c=document.getElementById('chooseFolderBtn');if(c){c.textContent='💾 همین حالا پشتیبان بگیر';}
  var cl=document.getElementById('clearFolderBtn');if(cl)cl.style.display='none';
  var tg=document.getElementById('autoDownloadToggle');if(tg&&tg.closest('label'))tg.closest('label').style.display='none';
 };
 window.azaAutoDownloadPref=function(){return true};

 /* ---------- downloads → save to Documents/AZA-Export + share sheet ---------- */
 async function saveBlobNative(blob,name){
  try{
   name=safeName(name);var b64=await blobToBase64(blob);
   var isBackup=/^AZA_Backup/.test(name);
   var w=await writeFileSmart(isBackup?BACKUP_DIR:EXPORT_DIR,name,b64,true);
   toast('فایل در «'+folderLabel+'» ذخیره شد.');
   try{await Share.share({title:name,url:w.uri,dialogTitle:'ارسال یا باز کردن فایل'})}catch(e){}
  }catch(e){console.error(e);toast('ذخیره فایل انجام نشد؛ مجوز ذخیره‌سازی برنامه را بررسی کن.')}
 }
 var origClick=HTMLAnchorElement.prototype.click;
 HTMLAnchorElement.prototype.click=function(){
  if(this.hasAttribute('download')&&/^blob:/.test(this.href)){
   var href=this.href,name=this.getAttribute('download')||'AZA-file';
   fetch(href).then(function(r){return r.blob()}).then(function(b){return saveBlobNative(b,name)}).catch(function(e){console.error(e);toast('ذخیره فایل انجام نشد.')});
   return;
  }
  return origClick.call(this);
 };

 /* ---------- sharing invoices ---------- */
 window.shareInvoiceAsText=async function(){
  var inv=invoices.find(function(x){return x.id===currentInvoiceId});if(!inv){toast('فاکتور پیدا نشد.');return}
  var text=invoiceShareText();document.getElementById('shareChoiceDialog').close();
  try{await Share.share({title:'فاکتور AZA '+invoiceDisplayNo(inv),text:text,dialogTitle:'ارسال فاکتور'})}catch(e){}
 };
 window.shareInvoiceAsImage=async function(){
  var inv=invoices.find(function(x){return x.id===currentInvoiceId});if(!inv){toast('فاکتور پیدا نشد.');return}
  document.getElementById('shareChoiceDialog').close();
  try{
   var canvas=makeInvoiceCanvas();
   var blob=await new Promise(function(r){canvas.toBlob(r,'image/png')});if(!blob)throw new Error('canvas');
   var b64=await blobToBase64(blob),name='AZA-invoice-'+invoiceDisplayNo(inv)+'.png';
   var r=await FS.writeFile({path:name,data:b64,directory:'CACHE'});
   await Share.share({title:'فاکتور AZA '+invoiceDisplayNo(inv),url:r.uri,dialogTitle:'ارسال تصویر فاکتور'});
  }catch(e){if(!isCancel(e))toast('ارسال تصویر فاکتور انجام نشد.')}
 };

 /* ---------- printing: window.open('') is emulated and sent to Android's print service ---------- */
 var origOpen=window.open;
 window.open=function(url,target){
  if(url&&url!==''&&url!=='about:blank')return origOpen.apply(window,arguments);
  var buf='';
  var fake={
   document:{open:function(){buf=''},write:function(h){buf+=h},close:function(){
     var html=buf,m=/@page\s*\{[^}]*?size:\s*([\d.]+)mm\s+([\d.]+)mm/i.exec(html);
     AzaNative.printHtml({html:html,name:'AZA',widthMm:m?Number(m[1]):0,heightMm:m?Number(m[2]):0}).catch(function(e){toast('چاپ انجام نشد.');console.error(e)});
   }},
   focus:function(){},print:function(){},close:function(){},onload:null
  };
  return fake;
 };

 /* ---------- Android back button ---------- */
 var lastBack=0;
 AppPlugin.addListener('backButton',function(){
  var dlgs=document.querySelectorAll('dialog[open]');
  if(dlgs.length){var d=dlgs[dlgs.length-1];if(d.id==='barcodeScannerDialog'&&typeof closeBarcodeScanner==='function'){try{closeBarcodeScanner()}catch(e){}}try{d.close()}catch(e){}return}
  var ls=document.getElementById('loginScreen');
  var onLogin=ls&&getComputedStyle(ls).display!=='none';
  var active=document.querySelector('.page.active');
  if(!onLogin&&active&&active.id!=='dashboard'){showPage('dashboard');return}
  var now=Date.now();
  if(now-lastBack<2000){AppPlugin.exitApp()}else{lastBack=now;toast('برای خروج، یک بار دیگر بازگشت را بزن.')}
 });

 /* ---------- status bar ---------- */
 try{StatusBar.setBackgroundColor({color:'#172b4d'});StatusBar.setStyle({style:'DARK'})}catch(e){}
})();
