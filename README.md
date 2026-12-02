> **公開版について**: 開発メモ・仕様書は含まれていません。
> 運賃表 `extension/carrier-rates.json` は、Orange Connex の料金ガイド(eBay SpeedPAK)から作ったものです。料金は改訂されるので、使う前に最新の料金ガイドで確認してください。
> 在庫リストの照合は、環境変数 `FIRST_STOCK_FILE` / `SECOND_STOCK_FILE` に在庫リストのパスを指定したときだけ動きます。
# eBay Category View v3（段階2）

eBayの商品ページに、日本の仕入れ先12サイトの検索ボタン、楽天市場・Yahoo!ショッピングの国内価格、見込み利益、2つの在庫リストとの重複を表示するChrome拡張です。検索語と価格情報は商品ページの表示から読み、商品ページを開いただけでは国内価格を検索せず、eBay APIも呼びません。v1の検索結果ページ向け機能も残しています。

## 準備

1. Node.js 18以上を入れます。
2. 国内価格検索を使う場合は、リポジトリ直下の `.env` に次の3項目を設定します。値をソース、ログ、画面、レポートへ載せないでください。

   ```text
   RAKUTEN_APP_ID=（自分の値）
   RAKUTEN_ACCESS_KEY=（自分の値）
   YAHOO_CLIENT_ID=（自分の値）
   ```

   楽天の登録済みドメインは、既存の `副業/国内仕入れ・国内販売/Amazon/scout/config.json` の `referer` を読みます。別の設定ファイルを使う場合は、そのJSONファイルの場所を `JP_PRICES_CONFIG_FILE` で指定できます。

3. PowerShellで中継を起動します。

   ```powershell
   .\start-proxy.ps1
   ```

4. v1のeBay API機能も使う場合だけ、eBay Developer Programの本番用App IDとCert IDを作業フォルダ外の自分専用ファイルへ次の名前で保存します。値をこのREADMEやソースコードへ書かないでください。

   ```text
   EBAY_APP_ID=（自分のApp ID）
   EBAY_CERT=（自分のCert ID）
   ```

   そのファイルの場所を一時的に指定して起動します。

   ```powershell
   $env:EBAY_ENV_FILE = '認証情報ファイルのフルパス'
   .\start-proxy.ps1
   ```

必要なら在庫リストの場所を `FIRST_STOCK_FILE` と `SECOND_STOCK_FILE` で変更できます。中継は両方を読むだけで書き換えません。`127.0.0.1` だけで待ち受けます。

## Chromeへ読み込む

1. Chromeで `chrome://extensions/` を開きます。
2. 右上の「デベロッパーモード」をオンにします。
3. 「パッケージ化されていない拡張機能を読み込む」を押し、このフォルダの `extension` を選びます。
4. eBayの商品ページまたは検索結果を開き直します。

拡張の「詳細」から「拡張機能のオプション」を開くと、表示項目と中継URLを変更できます。

商品ページでは、日本語ワードを確認して「国内の値段を調べる」を押すと、安い順に最大3件が表示されます。検索結果は24時間保存され、一番安い合計が仕入値へ自動入力されます。検索は1日300回まで、同時2件までです。Yahoo!ショッピングの利用は自分用・少量・非公開を前提にしてください。

仕入値を入れると利益と「◎／△／集客用／×」が表示されます。重さは未入力でも計算できますが、現在の原本には重量別SpeedPAK表がないため、暫定平均送料を使います。為替・手数料・送料・関税・還付率は `extension/profit-settings.json` に分離しています。

## 動作確認とテスト

重複チェック用の中継は、次のように鍵なしでも確認できます。これはeBay APIへ通信しません。

```powershell
curl http://127.0.0.1:8790/health
```

v1の `/item` を確認する次の操作だけは実eBay APIへ問い合わせます。必要なときだけ手動で実行してください。

```powershell
node proxy/server.mjs
curl http://127.0.0.1:8790/item/377588249017
```

自動テストは実eBay・楽天・Yahooへ通信せず、作り物の応答だけを使います。

```powershell
node --test proxy/test
node --test extension/test
```

## 困ったとき

- 「重複: 中継停止・未確認」と出る: PowerShellの中継画面を閉じていないか確認します。段階1だけなら `EBAY_ENV_FILE` は不要です。
- 「国内価格APIの鍵が不足しています」と出る: `.env` の3項目が設定されているか、値を表示せず項目名だけ確認します。
- 「楽天の設定が足りません」と出る: `referer` の設定ファイルを確認します。
- パネルが出ない: 拡張機能ページの再読み込みボタンを押し、eBayページも再読み込みします。
- 売値や買い手送料が空欄: eBayの表示を読み取れなかったため、ページで確認して欄へ入力します。
- 送料が実際と違う: 重量別SpeedPAK表が原本に追加されたら `extension/profit-settings.json` の表を更新します。
- 表示が古い: `proxy/.cache` の結果は24時間で自動的に期限切れになります。

認証情報やトークンを、画面写真、ログ、README、Gitへ載せないでください。
