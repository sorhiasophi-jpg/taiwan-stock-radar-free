# 台股雷達 6.0：免信用卡免費架構

目標：保留技術摘要、38項觀察規則、法人同買／連買、K棒突破、缺口及回補、持股與觀察名單、匯出、可選Telegram雲端警示與手機安裝。只使用 Workers Free、D1 Free、GitHub 公開程式庫的標準 Ubuntu Actions runner。不開通 R2，不開通付費、Copilot或模型服務；沒有模型 API 呼叫。未來平台規則可能改變；若遇免費限額則報錯／暫停，不能自行升級付費。

## 程式與資料分工

個股卡片呈現簡短建議、資料日期及缺資料提示；完整來源、載入方式、法人基準與研究分明細集中在「其他／備份 → 資料來源與更新說明」。產業以中文名稱呈現，例如14為建材營造；舊報表與匯入資料也會轉換，無法辨識時顯示「產業待確認」。

連線後會自動載入整份精選榜單及追蹤股票的日線，每批最多4檔、批次依序執行。技術摘要、法人同買、符合條件的帶量突破與缺口標籤直接顯示在卡片。精選榜單不受額外追蹤20檔限制；同一報表已取得的技術資料在後續批次與每分鐘更新時保留，新報表則重新載入。失敗批次不阻塞其餘股票，缺資料明確標示並於10分鐘後自動重試，頁面切到背景暫停新增批次。日線沿用既有D1快取，指標仍由裝置計算；不會保證每檔都有正向訊號。

1. scripts/prepare.mjs 在 GitHub Actions 執行全市場抓價、法人、基本面評分與最多4檔雲端持股警示分析。先分批上傳，再核對筆數標為完整；中途失敗不能取代已發布資料。
2. Cloudflare 原生 Cron 每天 UTC 00:00（Asia/Taipei 08:00）只檢查並發布準備好的 D1 資料，不在 Cron 內下載並計算全市場。
3. 手機讀取每日報表、即時來源及歷史日線。指標與38項技術觀察直接在裝置上計算，與原計算規則相同；不使用AI。
4. D1 保存行情、最近7天分代資料、日線快取、更新狀態與選擇啟用的雲端警示。清理時保護目前發布與候選資料。
5. 保留手動更新按鈕，改成排入背景 GitHub 工作；免費版約每30分鐘檢查一次請求，GitHub排程可能延遲，排隊與完成需時間，頁面前景每60秒讀取最新報表。

## 排程與時間

GitHub每小時10、40分執行輕量請求檢查；完整抓價只在台灣07:10、07:40準備資料，08:10補救，以及有擁有者手動請求時執行。Cloudflare 於08:00發布。GitHub排隊、來源中斷、主機延遲皆可能使更新晚於八點；不承諾秒準時。若尚無完整候選，保留舊報表並顯示not_ready；08:10或延遲執行的背景工作完成後可發布。早上八點尚未開盤，技術分析通常是上一完成交易日。相同資料日不重複發Telegram。

GitHub 工作只提交公開的資料日、產生時間和筆數，讓程式庫有正常的報表產物更新；不提交持股或秘密。若公開程式庫60天沒有活動，GitHub可能停用排程，需從Actions頁查看及重新啟用。

## 私人資料與金鑰

- RADAR_ACCESS_TOKEN：至少24字元，擁有者管理功能。
- RADAR_VIEWER_TOKEN：另一組至少24字元，提供家人檢視，不能改雲端警示。
- RADAR_UPLOAD_TOKEN：僅背景工作上傳資料及發布，儲存於Worker秘密與GitHub Actions Secrets，不交給一般訪客。
- GH_DISPATCH_TOKEN、GH_REPOSITORY：選用的即時工作啟動設定，不是必要。預設採免費背景請求佇列，無須把GitHub登入憑證交給Worker。
- TELEGRAM_BOT_TOKEN、TELEGRAM_CHAT_ID：選用，缺少仍能更新資料。
- GitHub只需要RADAR_URL與RADAR_UPLOAD_TOKEN兩項Actions Secrets。它們不放程式、不寫公開日誌或public-status.json。

持股成本、張數、損益、筆記仍在各裝置的瀏覽器。雲端警示只有擁有者選擇啟用的前4檔代號與停損／目標，保存在受權限保護的D1；不是每個訪客各自一個後端帳號。匯出行情報告不包含私人成本／筆記。檢視者讀取不到擁有者推播文字。

## 部署／重建

需要Node.js 24（測試使用node:sqlite）。進入資料夾後：

```sh
node scripts/build.mjs
node scripts/test.mjs
node scripts/test-technical.mjs
node scripts/test-free.mjs
node scripts/test-auto-analysis.mjs
node scripts/validate-artifact.mjs
npx wrangler@4 login
npx wrangler@4 d1 create tw-stock-radar-free
```

若資料庫已存在，沿用對應ID，不能重複建立或刪掉重建。wrangler.toml的DB綁定填入正確ID，再執行：

```sh
npx wrangler@4 d1 migrations apply tw-stock-radar-free --remote
npx wrangler@4 deploy
npx wrangler@4 secret put RADAR_ACCESS_TOKEN
npx wrangler@4 secret put RADAR_VIEWER_TOKEN
npx wrangler@4 secret put RADAR_UPLOAD_TOKEN
```

只選免費方案；出現信用卡、訂閱或升級要求即停止。不要新增R2、AI或付費runner。將程式上傳自己的公開GitHub程式庫。啟用.github/workflows/prepare.yml，設定上述兩項GitHub Secrets，先手動跑一次。

src/backend.mjs沿用資料解析與計算引擎，其中BUCKET介面只供背景工作的MemoryStore相容使用；實際部署入口是src/free-worker.mjs建置後的worker/index.js，使用DB綁定，不連R2。不要直接部署backend.mjs的舊fetch入口。

## 驗證

本版60項測試：27項既有功能、17項技術整合、16項免費架構。另驗證建置、前端腳本語法、CSP、瀏覽器計算結果與伺服器原演算法一致、完整資料才發布、八點排程不下載全市場、部分上傳失敗保留原資料、私人警示不外洩。

實際部署與手機／排程驗證狀態見SCHEDULE.md，不能只以程式設定推定線上成功。一般使用與排程不耗AI token；使用AI協助寫程式的對話本身仍依該服務用量規則。

手機開啟實際部署的HTTPS網址，在其他／備份輸入金鑰。iPhone Safari分享→加入主畫面；Android／電腦由瀏覽器選單安裝。金鑰只保留目前頁面記憶體；換裝置先備份再還原持股與筆記。

## 平台依據

- https://www.cloudflare.com/products/workers/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://docs.github.com/en/billing/concepts/product-billing/github-actions
- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule

## 技術觀察與限制


保留卡片白話技術摘要、全部符合標籤、法人同買／對做／同賣、進場區與防守價。摘要先呈現一項風險及至多兩項正向訊號；所有符合標籤仍完整保留在卡片與詳情，不以堆疊標籤加分或改動每日榜單排名。使用者有實際報價時才判斷高於／位於／低於進場區；缺少日線或現價時不補假建議。

法人最多查核5個最近資料日，以便辨識4日連買。週末跳過；遇無法核實的平日資料就停止，並標示已確認範圍。「土洋同買」是同日外資與投信皆淨買超；連買使用三大法人合計，分項與總額在報告中明確列示。上櫃分項資料來源目前不保證涵蓋，缺資料不推定法人同買。

38項觀察規則列於 INDICATOR_CATALOG.md，包含缺口、K棒、趨勢、價量、動能、波動、CMF等。另保留數值 MA5/10/20/60、KD(9,3,3)、RSI14、MACD(12,26,9)、布林20日±2σ、量能比、五日均量、ATR14，新增20日支撐／壓力、乖離、ATR占比、布林%B、ROC10、窗口OBV、CMF20。量能比的均量不含當日，五日均量欄位包含當日，兩者不同。

缺口回看已載入最後60根K棒，記錄原範圍、剩餘範圍、部分／完全回補及首次回補日期。此範圍以外的未補缺口未知。突破、普通、持續、竭盡、島形缺口均有規則與依據；持續／竭盡是候選，不能用當天資料確定未來走勢。全K缺口並非只有開盤與昨收之差。使用未還原價，除權息／分割／異常資料可能造成缺口，尚未連結公司行事曆以排除事件。

詳情可展開所有觀察條件，包括符合、未符合、資料不足。其他／備份頁新增 JSON／CSV 匯出目前載入標的的全部指標、觀察依據、法人日期、缺口紀錄；JSON另含歷史K線。不是一次替全市場1800檔都抓完技術分析。個股複製報告也包括完整觀察項目。匯出行情不含私人持股成本或筆記。

規則參考：[ChartSchool 技術指標](https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators)、[缺口分析](https://chartschool.stockcharts.com/table-of-contents/chart-analysis/gaps-and-gap-analysis)。本程式的數值門檻與複合條件是明確列出的研究規則，未經回測，不宣稱訊號能預測獲利或反轉。
