# 已部署的免費更新系統

- 網站：https://tw-stock-radar-free.sorhiasophi.workers.dev
- 程式庫：https://github.com/sorhiasophi-jpg/taiwan-stock-radar-free
- Cloudflare Workers目前方案：Free（官方後台已核對Current plan），未開通付費、R2或AI服務，未填信用卡。
- D1資料庫與資料表已建立，三項實際金鑰僅放Worker秘密；GitHub只保存RADAR_URL與RADAR_UPLOAD_TOKEN兩項加密Actions Secrets。
- GitHub工作prepare.yml已啟用。標準Ubuntu runner第一輪於2026-12-04 20:15:31台灣時間成功完成抓價、保存與公開狀態更新。
- 成功工作紀錄：https://github.com/sorhiasophi-jpg/taiwan-stock-radar-free/actions/runs/47332417532
- 真實報表共2358筆行情，資料日2026-12-04，獨立API請求已讀回；股票可能沒有成交價，保留null與缺資料狀態。
- 手機390×844尺寸已驗證：卡片、上市2330與上櫃3131查詢、技術摘要、38項觀察規則與缺口清單；無頁面錯誤，無整頁水平溢出。這是瀏覽器手機尺寸測試，未代替實體iPhone／Android裝置測試。
- Cloudflare原生排程已實際測試：2026-12-04 20:24:00台灣時間觸發，20:24:01.673完成；trigger=cloudflare-cron、status=unchanged、資料日2026-12-04，符合無新資料不重複推播。
- 已將測試用每分鐘觸發移除，正式僅保留0 0 * * *（UTC），即台灣每天08:00。首次正式八點為2026-12-05 08:00；當時刻尚未發生，不宣稱已驗證該次執行。設定變更仍可能需要平台傳播時間。
- GitHub每小時10、40分檢查手動更新請求；全市場準備只在台灣07:10、07:40、08:10或有手動請求時執行。排程與來源可能延遲，八點是檢查／發布時間，不保證當秒取得新資料。缺完整候選時保留原報表並標示not_ready。
- Telegram Bot未設定，目前不發送；保留選擇啟用的早報與擁有者前4檔雲端警示功能。
- 60項測試通過，未呼叫AI模型；一般使用、指標計算與定時工作不耗AI token。
- 舊私人Sites網站與原AI排程不屬此免費新站，尚待擁有者在舊排程卡按暫停；不能推論建立新站已自動停用舊任務。網站和現有資料均保留。
