# AI Agent 區網主機架設指南

本指南適用於 Codex、OpenClaw、Hermes 及其他能檢視 GitHub 專案並執行終端機命令的 Agent。目標是在一台電腦啟動區網主機，讓同一個區域網路中的電腦或手機加入遊戲。Agent 必須能在主機電腦本機執行命令，或已取得該電腦的終端機工作階段；只讀取 GitHub 專案無法替另一台未連線的電腦安裝或啟動服務。

## 架構與限制

- 主機電腦必須安裝 Node.js，並在專案根目錄執行 `npm run lan`。此命令會建置網頁，再啟動負責房間、遊戲同步及主機存檔的 Node.js 伺服器。
- 所有參與者都要在瀏覽器開啟主機終端機列出的區網網址，例如 `http://192.168.1.20:5173`。請勿讓玩家使用 GitHub Pages 網址進入網路遊戲；Pages 是靜態網站，只能執行單機遊戲。
- `npm run dev` 是本機開發用 Vite 伺服器，不提供網路遊戲 API；架設多人主機請使用 `npm run lan`。
- 主機進度保存在專案的 `data/lan-state.json`。保留此檔即可保留主機的網路遊戲紀錄；不要將它提交到 Git，也不要未經使用者同意覆寫或刪除。
- 伺服器會監聽區網介面。僅在可信任的私人區域網路使用；不要設定路由器連接埠轉發、公開隧道或其他網際網路入口。

## Agent 執行流程

### 1. 確認專案目錄與狀態

專案根目錄應包含 `package.json`、`package-lock.json`、`server.js` 和 `src/`。確認啟動命令：

```sh
npm pkg get scripts.lan
```

若電腦上尚無專案，可複製 GitHub 主分支：

```sh
git clone https://github.com/topcatclaw2/Rich3D.git
cd Rich3D
```

若需要複製專案但 `git --version` 無法執行，先依作業系統使用 Git 官方安裝程式或既有套件管理器安裝 Git，再確認 `git --version` 成功。若 Agent 目前已取得專案檔案，則不必為了啟動遊戲額外安裝 Git。

若已有專案，先執行 `git status --short --branch`。有使用者未提交的變更時，先保留並告知使用者；不要用 `git reset --hard`、`git clean` 或其他會丟棄檔案的命令。只有工作目錄乾淨且需要更新版本時，才使用 `git pull --ff-only origin main`。

### 2. 檢查 Node.js 與 npm

執行：

```sh
node --version
npm --version
```

本專案需要 Node.js 20.19 以上，或 22.12 以上。用以下命令判斷版本是否符合專案需求；不符合時需先安裝 Node.js 再執行檢查：

```sh
node -e "const [major,minor]=process.versions.node.split('.').map(Number); const ok=(major===20&&minor>=19)||(major===22&&minor>=12)||major>22; console.log(process.versions.node+(ok?'：符合需求':'：版本不符合需求')); if(!ok) process.exit(1)"
```

若 `node` 或 `npm` 不存在，或版本不符合要求，建議使用仍受支援且符合版本需求的 Node.js LTS。Windows 可使用 `winget install --id OpenJS.NodeJS.LTS --exact`；macOS 可使用 `brew install node` 或 Node.js 官方安裝程式；Linux 若已安裝 nvm，可執行 `nvm install --lts` 及 `nvm use --lts`。若 Linux 沒有 nvm，先確認發行版套件庫提供的 Node.js 符合上述版本，再使用套件管理器安裝；若不符合，改用 Node.js 官方安裝來源或使用者已採用的版本管理工具。不要假設 Linux 發行版內建版本符合要求。安裝後重新開啟終端機，再執行版本檢查。

若 Agent 所在環境要求核准系統套件安裝，或安裝程式需要使用者確認，應停下來請使用者完成該步驟，不要繞過環境核准。

### 3. 安裝專案依賴

在專案根目錄確認 Vite 依賴是否存在。若不存在，使用 lockfile 安裝固定版本的依賴：

PowerShell：

```powershell
if (-not (Test-Path .\node_modules\vite\bin\vite.js)) { npm ci }
```

macOS／Linux：

```sh
if [ ! -f node_modules/vite/bin/vite.js ]; then npm ci; fi
```

Windows 也可以雙擊 `start-game.cmd`；啟動器會在缺少 Vite 時執行 `npm ci`，然後啟動區網主機。

### 4. 啟動主機並確認服務

在專案根目錄執行：

```sh
npm run lan
```

保持此終端機開啟。成功時會顯示主機可用的區網網址及本機網址。用下列命令確認遊戲 API 已就緒：

PowerShell：

```powershell
$port = 5173 # 若使用自訂連接埠，改成主機啟動時設定的連接埠
Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/status" -TimeoutSec 5
```

macOS／Linux：

```sh
port=5173 # 若使用自訂連接埠，改成主機啟動時設定的連接埠
curl --fail --silent "http://127.0.0.1:$port/api/status"
```

伺服器會在啟動終端機中持續執行；請在另一個終端機執行健康檢查。回應應為 JSON，包含 `port` 和 `addresses`。若沒有成功回應，先檢查啟動終端機的錯誤及連接埠是否已被占用，不要把 Pages 網址當成主機網址。

若 5173 已被占用，可改用其他連接埠。啟動後，健康檢查命令中的連接埠也必須改成相同數值：

PowerShell：

```powershell
$env:PORT = '5174'
npm run lan
```

macOS／Linux：

```sh
PORT=5174 npm run lan
```

### 5. 讓玩家加入

伺服器會列出一個或多個 IPv4 網址。不要使用 `localhost` 或 `127.0.0.1` 給其他玩家；先比對主機的 Wi-Fi／乙太網路介面與玩家連線的網路，選擇同一個區域網路上的 IP。Windows 可用 `Get-NetIPConfiguration`、macOS 可用 `ifconfig`、Linux 可用 `ip -4 addr` 檢視介面。排除 VPN、Docker、虛擬機及其他與玩家網路不同的介面；若無法判斷，將候選網址一併列給使用者確認，不要宣稱未驗證的網址必定可用。

將選定的區網網址提供給玩家，並確認主機與加入者連上可互通的同一個區域網路。玩家在瀏覽器開啟該網址後，選擇首頁「網路遊戲」中的建立主機或加入房間流程。手機可作為加入者使用；主機仍需在可執行 Node.js 的電腦上運作。

若 Windows 防火牆跳出提示，只允許 Node.js 在「私人網路」通訊。macOS 或 Linux 若啟用防火牆，也只允許可信任區域網路的必要連線。若提示未出現但其他裝置無法連線，請使用者檢查私人網路防火牆、Wi-Fi 用戶端隔離及 VPN；不要自行停用防火牆、開啟公用網路存取或新增路由器轉發規則。

遊戲結束或不再提供服務時，在主機終端機按 `Ctrl+C`。重新啟動 `npm run lan` 後，可由原主機瀏覽器恢復房間及紀錄。

## Agent 完成後回報

主機啟動後，向使用者簡要回報以下資訊：

- Node.js 版本是否符合需求，以及是否安裝了 Node.js 或執行 `npm ci`。
- 主機服務是否啟動，`/api/status` 是否回傳包含 `port` 和 `addresses` 的 JSON。
- 可供玩家開啟的 `http://<區網 IP>:<連接埠>` 網址；若有多個候選 IP，說明需要使用者確認哪個網路介面與玩家相同。
- 玩家需連上同一個可互通的區域網路；GitHub Pages 網址只供單機遊戲。
- 主機終端機需保持執行；若防火牆詢問，只允許私人網路。不要停用防火牆、開啟公用網路或設定路由器連接埠轉發。

若 Agent 無法讓主機程序持續執行，必須明確告知使用者如何在本機終端機啟動並保持視窗開啟，不要回報尚未實際啟動的網址為可用主機。
