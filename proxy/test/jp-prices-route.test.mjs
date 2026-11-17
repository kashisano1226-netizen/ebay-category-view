import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.mjs';

test('POST /jp-prices は注入した国内価格サービスを呼ぶ', async () => {
  let received;
  const server = createServer({
    jpPriceService: {
      search: async input => {
        received = input;
        return { items: [], searchedAt: '2026-10-23T00:00:00.000Z', cached: false };
      }
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/jp-prices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jan: '4901234567894', mpn: 'MODEL-1', query: '日本語 ノート' })
    });
    assert.equal(response.status, 200);
    assert.deepEqual(received, { jan: '4901234567894', mpn: 'MODEL-1', query: '日本語 ノート' });
    assert.deepEqual(await response.json(), { items: [], searchedAt: '2026-10-23T00:00:00.000Z', cached: false });
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
