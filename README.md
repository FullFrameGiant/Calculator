# 工程計算機（PWA）

Hex / Dec / Bin 計算機，可以「加入主畫面」當 iPhone app 用，離線也能開。

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` | 畫面結構 |
| `style.css` | 外觀（可愛立體風） |
| `engine.js` | 計算核心（進制、二補數、Overflow、兩組運算） |
| `app.js` | 按鍵、點選、長按複製、存檔 |
| `manifest.webmanifest`、`sw.js`、`icons/` | PWA：主畫面圖示、離線快取 |

## 在電腦上先試

直接用 Chrome / Edge 打開 `index.html` 就能用（電腦鍵盤也能打：0–9、A–F、+ − * /、Enter、Backspace、Esc、N = Next）。
用 `file://` 開時離線快取不會啟用，這是正常的。

## 裝到 iPhone

iPhone 要從 **HTTPS 網址** 開，才能裝成 app。最簡單是 GitHub Pages（免費）：

1. 在 GitHub 建一個新的 repository（例如 `calculator`），Public。
2. 把這個資料夾裡的所有檔案（含 `icons` 資料夾）上傳到 repository 根目錄。
3. Repository → **Settings → Pages** → Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾 `/ (root)`，按 Save。
4. 等 1–2 分鐘，網址會是 `https://<你的帳號>.github.io/calculator/`。
5. iPhone 用 **Safari** 打開網址 → 下方「分享」按鈕 → **加入主畫面**。

也可以放在任何有 HTTPS 的主機上（例如自己用 Tailscale Funnel 開出來的網址），只要整個資料夾放在同一個路徑下即可。

### 更新版本

改完檔案重新上傳即可。App 會先用舊的快取開，背景抓到新版後，**下次開啟**就是新版。

## 操作說明（Digits 頁）

- **點 Hex / Dec. / Bin. 標籤**：切換輸入進制（預設 Hex）。Dec 時 A–F 反灰，Bin 時只剩 0、1。
- **Dec 欄左上角的 `32-bit`**：點一下切換位元寬度 8 → 16 → 32。
  - 合法範圍：−2^(N−1) ～ 2^N − 1。超出就顯示 **Overflow**。
  - Dec 顯示數值本身（負數帶負號）；Hex / Bin 的負數用 N-bit 二補數顯示。
- **± 鍵**：正負號切換。
- **+ − × ÷**：先乘除後加減，除法整數捨去（向 0 取整），除以 0 顯示 Error。畫面會顯示整個算式，按 = 才算出結果。
- **Next**：這一組固定（有算式就先算出結果），開第 2 組。最多 2 組。
- **跨組運算**：
  - 在第 2 組還沒輸入時直接按運算子 → 自動用第 1 組的值開頭，例如 `FF +`。
  - 算式打到運算子後（例如 `AA +`），另一組會閃黃色，**點它**就把它的值帶進來 → `AA + FF`。
- **點另一組**（不是在等運算元時）：切換回那一組修改。
- **del**：刪最後一位／最後一個運算子；這組已經空了再按 → 刪掉這一行、回到上一組。
- **AC**：全部清除。
- **長按任一行**：複製那一行的數值（Bin 複製時不含空白）。
- 狀態會自動保存，關掉再開還在。
