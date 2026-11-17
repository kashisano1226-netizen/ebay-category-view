// eBayのページ（https）から自分のパソコン内の中継（http://127.0.0.1）へ直接つなぐと、Chrome が止めることがある。
// 拡張機能の裏方（このファイル）からつなげば、その制限を受けない。ページ側（content-item.js）はここに頼む。
// 通信先は設定の proxyUrl（既定 http://127.0.0.1:8790）だけに限る。それ以外のURLは受け付けない。
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'proxy-fetch') return false;
  (async () => {
    try {
      const base = String(message.base || '');
      if (base !== 'http://127.0.0.1:8790') throw new Error('許可されていない通信先です');
      const path = String(message.path || '');
      if (!path.startsWith('/')) throw new Error('パスが不正です');
      const init = { method: message.method === 'POST' ? 'POST' : 'GET' };
      if (init.method === 'POST') {
        init.headers = { 'Content-Type': 'application/json' };
        init.body = typeof message.body === 'string' ? message.body : JSON.stringify(message.body || {});
      }
      const response = await fetch(base + path, init);
      const data = await response.json();
      sendResponse({ ok: response.ok, status: response.status, data });
    } catch (error) {
      sendResponse({ ok: false, status: 0, error: String(error && error.message ? error.message : error) });
    }
  })();
  return true; // 非同期で返事する
});
