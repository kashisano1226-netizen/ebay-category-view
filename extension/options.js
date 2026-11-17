const defaults={proxyUrl:'http://127.0.0.1:8790',fee:true,shipping:true,sales:true,seller:true,duplicates:true};
const proxyUrl=document.getElementById('proxyUrl'),save=document.getElementById('save'),status=document.getElementById('status');
chrome.storage.sync.get(defaults,v=>{proxyUrl.value=v.proxyUrl;document.querySelectorAll('[data-key]').forEach(x=>x.checked=v[x.dataset.key]);});
save.onclick=()=>{const v={proxyUrl:proxyUrl.value.replace(/\/$/,'')};document.querySelectorAll('[data-key]').forEach(x=>v[x.dataset.key]=x.checked);chrome.storage.sync.set(v,()=>{status.textContent='保存しました';setTimeout(()=>status.textContent='',1500);});};
