export function isAllowedOrigin(origin) {
  if (!origin) return false;
  return origin === 'https://www.ebay.com' || /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
}
export function corsHeaders(origin) {
  return isAllowedOrigin(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Private-Network': 'true' } : {};
}

