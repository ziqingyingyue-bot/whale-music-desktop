# 致謝與第三方引用

鯨魚音樂 · 桌面版（`whale-music-desktop`）是對 Android 應用 `com.whale.music` 的桌面移植與再創作，也建立在許多開源專案、平台與第三方服務的基礎上。謹向所有作者、維護者與社群致上誠摯感謝。

本專案自身的原創源碼、文件與介面實作以 [PolyForm Noncommercial License 1.0.0](LICENSE) 提供，僅限非商業用途。下列第三方元件、原始應用、素材、商標與平台仍歸各自權利人所有，並依其原有許可或條款使用；它們**不在本專案的原創授權範圍內**。

## 一、執行環境與隨倉庫使用的開源程式

| 專案 | 版本／位置 | 來源連結 | 在本專案中的用途 | 授權 |
|---|---|---|---|---|
| **Electron** | 發行建置使用 Electron 執行時（歷史紀錄曾測試 31／45；不隨原始碼倉庫分發二進位） | [electronjs.org](https://www.electronjs.org/) · [GitHub](https://github.com/electron/electron) | 桌面版無邊框 Chromium／Node 視窗、主進程 IPC、媒體鍵與 Windows 媒體浮層 | MIT；Electron 內含 Chromium、Node.js 等，其餘聲明見官方發行物 |
| **Node.js** | 輕量版／單檔版執行時；建置工具使用本機 Node.js | [nodejs.org](https://nodejs.org/) · [GitHub](https://github.com/nodejs/node) | 後端本機 HTTP 服務、音源解析、靜態檔案服務與單檔執行（Node SEA） | MIT 風格許可 |
| **hls.js** | `1.5.13`；`app/renderer/vendor/hls.min.js` | [video-dev/hls.js](https://github.com/video-dev/hls.js) · [官網](https://hlsjs.video-dev.org/) | 播放 A 站／B 站等 HLS 流與 MV 音源 | Apache-2.0；完整許可與著作權見上游 [LICENSE](https://github.com/video-dev/hls.js/blob/master/LICENSE) |
| **Chromium** | 隨 Electron 發行物提供 | [chromium.org](https://www.chromium.org/) · [原始碼](https://chromium.googlesource.com/chromium/src/) | Electron 的渲染引擎；其 BSD 風格及第三方依賴聲明見 Electron／Chromium 發行物 | BSD 風格與各元件原有許可 |

## 二、建置、測試與打包工具（npm）

`app/package.json` 宣告以下開發依賴；實際鎖定版本與全部傳遞依賴見 `app/package-lock.json`。逐項名稱、版本、聲明授權與連結已整理於 **[docs/THIRD_PARTY_COMPONENTS.md](docs/THIRD_PARTY_COMPONENTS.md)**（160 個不同名稱與版本組合；MIT 129、BSD-2-Clause 8、BlueOak-1.0.0 7、Apache-2.0 7、BSD-3-Clause 4、ISC 4、0BSD 1）。

| 套件 | 鎖定版本 | 在本專案中的用途 | 來源連結 | 授權 |
|---|---|---|---|---|
| **@electron/asar** | `4.3.4` | 打包與處理 Electron ASAR 應用歸檔 | [GitHub](https://github.com/electron/asar) · [npm](https://www.npmjs.com/package/@electron/asar) | MIT |
| **@electron/fuses** | `2.1.3` | 建置時設定 Electron Fuses 安全選項 | [GitHub](https://github.com/electron/fuses) · [npm](https://www.npmjs.com/package/@electron/fuses) | MIT |
| **esbuild** | `0.28.2` | 產生輕量版靜態產物與打包程式碼 | [GitHub](https://github.com/evanw/esbuild) · [官網](https://esbuild.github.io/) · [npm](https://www.npmjs.com/package/esbuild) | MIT |
| **javascript-obfuscator** | `5.10.1` | 部分發行建置的 JavaScript 混淆工具 | [GitHub](https://github.com/javascript-obfuscator/javascript-obfuscator) · [官網](https://obfuscator.io/) · [npm](https://www.npmjs.com/package/javascript-obfuscator) | BSD-2-Clause |
| **postject** | `1.0.0-alpha.6` | 將 SEA blob 注入 Node.js 單檔執行檔 | [GitHub](https://github.com/electron/postject) · [npm](https://www.npmjs.com/package/postject) | MIT |

上述套件又引入 `glob`、`minimatch`、`acorn`、`terser`、`eslint` 等 155 個傳遞依賴。雖然多數只參與開發或建置，但它們同樣是不可或缺的螺絲釘；謝謝每一位 npm 套件作者、維護者、測試者與贊助者。

## 三、上游應用、美術素材與協議參考

- **原始 Android 應用 `com.whale.music` 1.5（鯨魚音樂）**：本專案是其桌面移植版，功能對照、資料介面與介面風格均源於原應用；`app/assets/` 的啟動圖、頭像、圖示、桌寵圖片等美術資源取自原 Android 應用，**未經重新繪製，權利歸原作者或權利人所有**，不適用本專案的開放許可。感謝原應用開發者與設計者帶來這個優秀的音樂播放器。
- **洛雪音樂（LX Music）與其自訂音源生態**：感謝 [lyswhut/lx-music-desktop](https://github.com/lyswhut/lx-music-desktop) 的作者與貢獻者公開桌面音樂播放器及自訂音源協議。`app/lxsource.js` 是為互操作自行編寫的最小宿主；第三方 `*.js` 音源腳本**不隨本倉庫分發**，其著作權與使用條款屬各自作者。`app/sources/` 僅為載入位置。
- **Meting 風格音樂介面生態**：原 Android 版使用的 Meting 介面思路源自 [metowolf/Meting](https://github.com/metowolf/Meting) 等開源生態；本桌面版為解決原介面失效自行實作多源解析，未包含 Meting 專案代碼，仍感謝其對公開音樂 API 互操作範例的貢獻。
- **OneBot／音源協議與 LRC／網易雲等介面知識**：感謝公開分享歌詞格式、播放地址解析、音源腳本協議與桌面播放器實作經驗的開發者。本專案只做客戶端互通，不宣稱擁有任何音樂、歌詞、封面或商標內容。

## 四、第三方平台、服務與商標

本專案為第三方播放器／客戶端，**與下列平台無隸屬、合作或背書關係**；所有名稱與商標歸各公司所有。感謝下列生態提供可互操作的服務，使用者應遵守各平台條款與著作權規定：

- **網易雲音樂**：[music.163.com](https://music.163.com/) — 主要音樂中繼資料、搜尋、歌單與部分播放來源。
- **騰訊音樂／QQ 音樂**：[y.qq.com](https://y.qq.com/) — 歌單、歌詞與播放來源之一。
- **酷狗音樂**：[kugou.com](https://www.kugou.com/) — 排行榜、歌單、音源。
- **酷我音樂**：[kuwo.cn](https://www.kuwo.cn/) — 歌單與音源。
- **咪咕音樂**：[music.migu.cn](https://music.migu.cn/) — 行動端音源之一。
- **5sing**：[5sing.kugou.com](https://5sing.kugou.com/) — 原創／翻唱音源。
- **Audius**：[audius.co](https://audius.co/) — 獨立音樂人音源。
- **AcFun**：[acfun.cn](https://www.acfun.cn/)；**bilibili**：[bilibili.com](https://www.bilibili.com/) — HLS 串流與 MV 音源。
- **千千音樂／番茄音樂／汽水音樂等**：歌單或音源互操作目標，名稱與服務歸各自權利人；部分非官方通道可能隨平台調整而失效。
- **GD Studio／歌詞翻譯等第三方網路服務**：本專案只呼叫其公開端點作歌詞或翻譯兜底，資料與可用性歸服務提供者；使用者的 AI Key 或搜尋請求僅依設定送往所選服務。
- **Microsoft Windows、WPF、PowerShell**：[Windows 開發文件](https://learn.microsoft.com/windows/) · [PowerShell](https://github.com/PowerShell/PowerShell) · [WPF 概觀](https://learn.microsoft.com/dotnet/desktop/wpf/overview/)。桌寵以 PowerShell + WPF 執行於 Windows；這些平台元件不隨本倉庫分發。

## 五、授權邊界與再次致謝

- 本專案的 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 保留第三方元件、素材與上游應用的簡明聲明；本文件提供更完整的作者、用途與來源連結。
- 第三方套件依各自授權，不因本專案採用 PolyForm Noncommercial License 而改變；原始應用美術資源與平台商標亦不在本專案授權範圍。若擬公開發行或商業使用，請自行重新確認所有素材、音樂平台協議與第三方許可。
- 衷心感謝所有直接依賴、間接依賴、上游應用作者、音樂平台、翻譯服務、文件貢獻者與測試者。願每一份對開源與內容生態的付出，都得到清楚署名與尊重。
