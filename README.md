# 一品湯線上點餐系統

台中西屯「一品湯」的正式版點餐網站：客人下單頁、店家後台接單通知、菜單管理。
Node.js 20+、**零 npm 依賴**（只用內建模組），不用 `npm install` 就能跑。

- 客人下單頁：`/`（菜單分類/搜尋、湯品加麵、購物車、自取/外送、可加入手機桌面 PWA）
- 店家後台：`/admin`（密碼登入、新訂單通知橫幅+提示音+震動、接單流程、今日統計、菜單管理改價/售完/新增刪除）
- 訂單成立後客人也可按「傳送訂單到店家 LINE」把明細傳到官方帳號 `@995dgvhy` 備用確認。

## 本機啟動

需要 Node.js 20 以上。

```bash
cd yi-pin-tang-ordering
ADMIN_PASSWORD=你設定的後台密碼 npm start
# 打開 http://localhost:3000 客人頁
# 打開 http://localhost:3000/admin 店家後台
```

Windows PowerShell：

```powershell
$env:ADMIN_PASSWORD="你設定的後台密碼"; npm start
```

第一次啟動會自動在資料目錄建立 `db.json`，並載入初始菜單 59 道（店內價＋Uber Eats 補回品項）。

## 環境變數

| 變數 | 必填 | 說明 |
| --- | --- | --- |
| `PORT` | 否 | 監聽連接埠，預設 `3000`（Render/Railway 會自動提供） |
| `DATA_DIR` | 建議 | 資料目錄（菜單、訂單 JSON）。預設 `./data`。**正式部署務必指向持久化磁碟/volume** |
| `ADMIN_PASSWORD` | **是** | 店家後台管理員密碼。未設定時後台登入會被拒絕並提示需設定 |
| `SESSION_SECRET` | 否 | 登入 session 簽名密鑰；未設定時由 `ADMIN_PASSWORD` 衍生 |
| `COOKIE_SECURE` | 否 | 網站走 HTTPS 時設 `1`，登入 cookie 只在 HTTPS 傳送 |

密碼請用夠長的隨機字串，不要用店名、電話、生日，也不要把密碼寫進程式碼或 Git。

## 部署到 Render

1. 把本資料夾推到 GitHub（`.env`、`data/` 已在 `.gitignore`，不會被推上去）。
2. 登入 Render → New → Blueprint → 連結這個 repo，Render 會讀取 `render.yaml`。
3. 部署時在環境變數填入 `ADMIN_PASSWORD`（`SESSION_SECRET` 會自動產生）。
4. 部署完成後用 Render 給的網址（`https://xxx.onrender.com`）打開客人頁，`/admin` 是後台。

**重要：資料持久化**
`render.yaml` 已設定 1GB 持久化磁碟掛在 `/var/data`，並把 `DATA_DIR` 指到那裡。
- 持久化磁碟需要**付費方案**（starter 以上）。
- **免費方案沒有磁碟**，而且會休眠：重新部署、重啟或休眠喚醒後，訂單和改過的菜單價格都可能遺失，客人打開也會先等喚醒。免費方案只適合試用，不要正式營業。
- 有磁碟時只能跑單一實例（本系統資料是單一 JSON 檔，本來就設計為單店單實例使用）。

## 部署到 Railway

1. 把本資料夾推到 GitHub，在 Railway 建立專案並連結 repo（Railway 會偵測 `Dockerfile` 或 Node 專案）。
2. 在服務的 Variables 設定：
   - `ADMIN_PASSWORD` = 你的後台密碼
   - `SESSION_SECRET` = 一串隨機字串
   - `DATA_DIR` = `/data`
   - `COOKIE_SECURE` = `1`
3. 在服務設定新增 **Volume**，掛載路徑填 `/data`。**沒掛 volume 的話，每次重新部署訂單資料就會消失。**
4. 在 Networking 產生公開網域（Generate Domain），或綁自訂網域。

Railway 目前沒有長期免費方案（有試用額度），正式使用請留意用量計費。

## 用 Docker 部署（任何主機）

```bash
docker build -t yi-pin-tang-ordering .
docker run -d --name yi-pin-tang \
  -p 3000:3000 \
  -e ADMIN_PASSWORD=你的後台密碼 \
  -e SESSION_SECRET=一串隨機字串 \
  -v yi-pin-tang-data:/data \
  yi-pin-tang-ordering
```

`-v yi-pin-tang-data:/data` 是持久化 volume，不要省略。

## 自訂網域與 HTTPS

1. 先買網域（例如在 Cloudflare、Namecheap、GoDaddy 或台灣註冊商購買，一年約幾百元台幣）。
2. 在 Render（Settings → Custom Domains）或 Railway（Settings → Networking → Custom Domain）加入你的網域，平台會給你一筆 CNAME（或 A）紀錄。
3. 到網域 DNS 設定新增該紀錄，等生效（通常幾分鐘到幾小時）。
4. Render/Railway 會自動簽發 HTTPS 憑證。確認用 `https://` 能打開後，把環境變數 `COOKIE_SECURE` 設為 `1` 並重新啟動。

PWA「加入手機桌面」和 service worker 在正式環境需要 HTTPS（localhost 除外），所以自訂網域或平台網址都要走 HTTPS。

## LINE 圖文選單改指向正式網址

網站上線後，把 LINE 官方帳號圖文選單的連結換成正式網址：

1. 電腦打開 LINE 官方帳號管理後台 → 圖文選單 → 編輯目前的選單。
2. 左格「線上點餐」動作選「連結」，標籤填 `線上點餐`，網址改成正式網站首頁（例如 `https://你的網域/`）。
3. 中格「營業資訊」維持文字回覆（地址、營業時間）。
4. 右格「聯絡店家」連結填 `tel:0424620010`，標籤填 `聯絡店家`。
5. 儲存並確認顯示期間涵蓋現在。

客人從 LINE 點進來下單，訂單會直接進店家後台跳通知；訂單完成頁的「傳送訂單到店家 LINE」按鈕保留作為備用確認管道。

## 備份 data 目錄

所有資料都在 `DATA_DIR` 目錄的 `db.json` 一個檔案裡（菜單、價格、訂單）。

- **備份**：定期把 `db.json` 複製一份存到安全的地方（例如每週下載一次，或用平台的磁碟快照功能）。
  - Render：可用 Shell 或一次性 Job 把 `/var/data/db.json` 內容取回。
  - Railway：可用 `railway run` 或把 volume 掛載後複製檔案。
  - Docker：`docker cp yi-pin-tang:/data/db.json ./db-backup.json`
- **還原**：停掉服務，把備份的 `db.json` 放回 `DATA_DIR`，再啟動服務。
- 檔案損壞時程式會自動把壞檔改名備份（`db.json.corrupt-時間`）並以初始菜單重新建立，但舊訂單會遺失，所以備份很重要。

## 店家日常使用

1. 營業前用店內平板/手機打開 `https://你的網域/admin` 登入，按「開啟提示音」（瀏覽器規定要先點一下才能播聲音）。
2. 客人下單後後台每 4 秒自動檢查，新訂單會跳紅色通知橫幅、響提示音、震動，未處理數量會顯示在「訂單」分頁徽章上。
3. 依序按「接單」→「開始製作」→「完成訂單」；要取消按「取消訂單」（今日營業額不含取消單）。
4. 改價格、售完、新增品項：後台「菜單管理」直接改，儲存後客人頁重新整理即生效；舊訂單金額保留下單當下價格，不受改價影響。
5. 後台頁面要保持開啟才會即時通知；把後台加入平板桌面、螢幕不要自動鎖定，效果最好。

## 常見問題

**後台登入顯示「尚未設定管理員密碼」**
環境變數 `ADMIN_PASSWORD` 沒設定。設定後重新啟動服務再登入。

**訂單或改過的價格不見了**
多半是 `DATA_DIR` 沒有指向持久化磁碟/volume，重新部署後資料被清空。請依上方部署步驟掛磁碟，並從備份還原 `db.json`。

**客人說加入桌面沒反應**
PWA 需要 HTTPS。確認網站是 `https://` 開頭；在 LINE 內建瀏覽器裡要先用預設瀏覽器（Safari/Chrome）開啟，再加入主畫面，頁面上的「加入手機桌面」按鈕會顯示步驟。

**新訂單沒有聲音**
先在後台按「開啟提示音」，並確認裝置沒靜音、後台分頁沒有被瀏覽器休眠。平板建議插電、關閉自動鎖定。

**忘記後台密碼**
到部署平台修改 `ADMIN_PASSWORD` 環境變數並重新啟動即可（已登入的 session 會失效，需重新登入）。

**可以線上付款嗎？**
本版未串接金流，客人下單後到店付款或依店家指示轉帳。之後要接 LINE Pay、街口或信用卡，需要另外申請商家帳號並串接 API。

## 專案結構

```
server.js            伺服器入口（API、資料層、登入驗證）
public/index.html    客人下單頁
public/app.js        客人端邏輯（菜單、購物車、結帳、PWA）
public/admin.html    店家後台頁
public/admin.js      後台邏輯（訂單通知、接單、菜單管理）
public/styles.css    共用樣式
public/manifest.webmanifest / sw.js / icon*  PWA 設定與圖示
render.yaml          Render 部署設定（含持久化磁碟）
Dockerfile           Docker 部署
data/db.json         執行後自動建立的資料檔（勿手動編輯營業中的檔案）
```
