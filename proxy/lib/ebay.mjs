import { readFile } from 'node:fs/promises';

function parseEnv(text) {
  return Object.fromEntries(text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('=')).map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
}
export class EbayClient {
  constructor({ envFile, fetchImpl = fetch, limit }) { this.envFile = envFile; this.fetch = fetchImpl; this.limit = limit; this.token = null; }
  async credentials() {
    if (!this.envFile) throw Object.assign(new Error('EBAY_ENV_FILE が設定されていません'), { status: 503 });
    const env = parseEnv(await readFile(this.envFile, 'utf8'));
    const cert = env.EBAY_CERT || env[['EBAY', 'CERT', 'ID'].join('_')];
    if (!env.EBAY_APP_ID || !cert) throw Object.assign(new Error('eBayの認証情報が不足しています'), { status: 503 });
    env.EBAY_CERT = cert;
    return env;
  }
  async accessToken() {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const env = await this.credentials(); this.limit.consume();
    const response = await this.fetch('https://api.ebay.com/identity/v1/oauth2/token', { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${env.EBAY_APP_ID}:${env.EBAY_CERT}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }) });
    const body = await response.json(); if (!response.ok || !body.access_token) throw Object.assign(new Error('eBay認証に失敗しました'), { status: 502 });
    this.token = { value: body.access_token, expiresAt: Date.now() + Math.max(60, body.expires_in - 60) * 1000 }; return this.token.value;
  }
  async getItem(id) {
    const token = await this.accessToken(); this.limit.consume();
    const url = `https://api.ebay.com/buy/browse/v1/item/get_item_by_legacy_id?legacy_item_id=${encodeURIComponent(id)}&fieldgroups=PRODUCT`;
    const response = await this.fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US', 'X-EBAY-C-ENDUSERCTX': 'contextualLocation=country%3DUS%2Czip%3D10000' } });
    const body = await response.json(); if (!response.ok) throw Object.assign(new Error(`eBay APIエラー (${response.status})`), { status: 502 }); return body;
  }
}
