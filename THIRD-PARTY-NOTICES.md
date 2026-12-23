# 第三方元件與素材聲明

本專案自身的原創源碼、文件與介面實作以 **PolyForm Noncommercial License 1.0.0（禁止商用）** 授權，僅限非商業用途（見 [LICENSE](LICENSE)）。

下列第三方元件、原始應用、素材、商標與其衍生內容**不屬於本專案的授權範圍**，各自保留原授權與權利。完整的作者、用途、版本與來源連結致謝見 **[ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)**；npm 依賴逐項清單見 **[docs/THIRD_PARTY_COMPONENTS.md](docs/THIRD_PARTY_COMPONENTS.md)**。

## 執行環境與函式庫

| 元件 | 版本／位置 | 授權 | 來源與說明 |
| --- | --- | --- | --- |
| **Electron** | 發行建置 Runtime（不隨原始碼倉庫分發） | MIT | [electronjs.org](https://www.electronjs.org/) · [electron/electron](https://github.com/electron/electron)；其內含 Chromium／Node 等第三方法律聲明見官方發行物 |
| **Node.js** | 輕量版／單檔版 Runtime | MIT 風格許可 | [nodejs.org](https://nodejs.org/) · [nodejs/node](https://github.com/nodejs/node) |
| **hls.js** | `1.5.13`；`app/renderer/vendor/hls.min.js` | Apache-2.0 | [video-dev/hls.js](https://github.com/video-dev/hls.js)，用於 HLS 串流播放 |
| **@electron/asar** | `4.3.4`（開發） | MIT | [electron/asar](https://github.com/electron/asar) |
| **@electron/fuses** | `2.1.3`（開發） | MIT | [electron/fuses](https://github.com/electron/fuses) |
| **esbuild** | `0.28.2`（開發） | MIT | [evanw/esbuild](https://github.com/evanw/esbuild) |
| **javascript-obfuscator** | `5.10.1`（開發） | BSD-2-Clause | [javascript-obfuscator](https://github.com/javascript-obfuscator/javascript-obfuscator) |
| **postject** | `1.0.0-alpha.6`（開發） | MIT | [electron/postject](https://github.com/electron/postject) |
| 其餘 npm 套件 | 見 `app/package-lock.json` | 各自授權 | 完整逐項連結清單見 [docs/THIRD_PARTY_COMPONENTS.md](docs/THIRD_PARTY_COMPONENTS.md) |

## 美術資源、原始應用與音源腳本

- **原始 Android 應用 `com.whale.music` 1.5（鯨魚音樂）**：本專案為其桌面移植。`app/assets/` 的啟動頁、頭像、圖示、桌寵圖片等美術資源取自原 Android 應用，**權利歸原作者或權利人所有**，不在本專案授權範圍；本專案未聲稱擁有這些素材。
- **[洛雪音樂 lx-music-desktop](https://github.com/lyswhut/lx-music-desktop)**：感謝其自訂音源協議與生態。`app/sources/` 下的第三方音源腳本**不在本倉庫內**，其權利與使用條款屬各自作者；本專案的 `app/lxsource.js` 僅為自行編寫之互操作宿主。
- **各線上音樂平臺**（網易雲音樂、QQ 音樂、酷狗、酷我、咪咕、5sing、Audius、AcFun、bilibili 等）的介面、內容、錄音、歌詞、封面與商標歸各自權利人所有；完整連結見 [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)。本專案僅為第三方客戶端與介面實現，不鼓勵或協助侵害著作權。
- 若你自行加入第三方腳本、模型、圖片或音樂素材，請自行確認其授權與使用條款，並自行承擔合規責任。

## 授權標示統一說明

本專案原創部分的現行授權以根目錄 [LICENSE](LICENSE) 的 **PolyForm Noncommercial License 1.0.0（禁止商用）** 為準；`app/package.json` 與 `app/package-lock.json` 的套件中繼資料亦已對齊。第三方元件不因本專案調整而改變授權。
