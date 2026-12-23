# 第三方依賴清單（npm／建置與開發工具）

本清單由 `app/package-lock.json` 產生，記錄實際鎖定的直接與傳遞依賴。這些套件主要用於建置、打包、靜態產物與開發工具，不代表都會被打包進最終應用程式；最終發行物仍應包含其實際使用元件的授權文件。

- 不同名稱與版本組合：160
- 聲明授權統計：MIT 129 個、BSD-2-Clause 8 個、BlueOak-1.0.0 7 個、Apache-2.0 7 個、BSD-3-Clause 4 個、ISC 4 個、0BSD 1 個

## 直接開發依賴

| 套件 | 版本 | 用途 | 授權 | 連結 |
| --- | --- | --- | --- | --- |
| `@electron/asar` | 4.3.4 | 打包與讀寫 Electron ASAR 歸檔 | MIT | [npm](https://www.npmjs.com/package/@electron/asar) · [GitHub/官網見套件中繼資料](https://registry.npmjs.org/@electron/asar) |
| `@electron/fuses` | 2.1.3 | 建置時調整 Electron Fuses 安全開關 | MIT | [npm](https://www.npmjs.com/package/@electron/fuses) · [GitHub/官網見套件中繼資料](https://registry.npmjs.org/@electron/fuses) |
| `esbuild` | 0.28.2 | 產生單檔／輕量版靜態產物的打包器 | MIT | [npm](https://www.npmjs.com/package/esbuild) · [GitHub/官網見套件中繼資料](https://registry.npmjs.org/esbuild) |
| `javascript-obfuscator` | 5.10.1 | 部分發行建置的 JavaScript 混淆工具 | BSD-2-Clause | [npm](https://www.npmjs.com/package/javascript-obfuscator) · [GitHub/官網見套件中繼資料](https://registry.npmjs.org/javascript-obfuscator) |
| `postject` | 1.0.0-alpha.6 | 將 SEA blob 注入 Node.js 單檔執行檔（postject） | MIT | [npm](https://www.npmjs.com/package/postject) · [GitHub/官網見套件中繼資料](https://registry.npmjs.org/postject) |

## 完整傳遞依賴

以下為直接依賴引入的套件，一併感謝其作者、維護者與貢獻者。

| 套件 | 版本 | 類型 | 聲明授權 | 連結 |
| --- | --- | --- | --- | --- |
| `@esbuild/aix-ppc64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/aix-ppc64) |
| `@esbuild/android-arm` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/android-arm) |
| `@esbuild/android-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/android-arm64) |
| `@esbuild/android-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/android-x64) |
| `@esbuild/darwin-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/darwin-arm64) |
| `@esbuild/darwin-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/darwin-x64) |
| `@esbuild/freebsd-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/freebsd-arm64) |
| `@esbuild/freebsd-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/freebsd-x64) |
| `@esbuild/linux-arm` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-arm) |
| `@esbuild/linux-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-arm64) |
| `@esbuild/linux-ia32` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-ia32) |
| `@esbuild/linux-loong64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-loong64) |
| `@esbuild/linux-mips64el` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-mips64el) |
| `@esbuild/linux-ppc64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-ppc64) |
| `@esbuild/linux-riscv64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-riscv64) |
| `@esbuild/linux-s390x` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-s390x) |
| `@esbuild/linux-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/linux-x64) |
| `@esbuild/netbsd-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/netbsd-arm64) |
| `@esbuild/netbsd-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/netbsd-x64) |
| `@esbuild/openbsd-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/openbsd-arm64) |
| `@esbuild/openbsd-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/openbsd-x64) |
| `@esbuild/openharmony-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/openharmony-arm64) |
| `@esbuild/sunos-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/sunos-x64) |
| `@esbuild/win32-arm64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/win32-arm64) |
| `@esbuild/win32-ia32` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/win32-ia32) |
| `@esbuild/win32-x64` | 0.28.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@esbuild/win32-x64) |
| `@inversifyjs/common` | 1.5.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/@inversifyjs/common) |
| `@inversifyjs/container` | 1.15.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/@inversifyjs/container) |
| `@inversifyjs/core` | 9.2.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/@inversifyjs/core) |
| `@inversifyjs/plugin` | 0.2.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/@inversifyjs/plugin) |
| `@inversifyjs/prototype-utils` | 0.1.3 | 開發 | MIT | [npm](https://www.npmjs.com/package/@inversifyjs/prototype-utils) |
| `@inversifyjs/reflect-metadata-utils` | 1.4.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/@inversifyjs/reflect-metadata-utils) |
| `@isaacs/nonrecursive-glob-match` | 1.1.0 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/@isaacs/nonrecursive-glob-match) |
| `@javascript-obfuscator/escodegen` | 2.4.2 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/@javascript-obfuscator/escodegen) |
| `@javascript-obfuscator/estraverse` | 5.4.0 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/@javascript-obfuscator/estraverse) |
| `@types/validator` | 13.15.10 | 開發 | MIT | [npm](https://www.npmjs.com/package/@types/validator) |
| `@vercel/blob` | 2.9.0 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/@vercel/blob) |
| `@vercel/cli-config` | 0.3.1 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/@vercel/cli-config) |
| `@vercel/cli-exec` | 1.0.1 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/@vercel/cli-exec) |
| `@vercel/oidc` | 3.8.10 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/@vercel/oidc) |
| `acorn` | 8.15.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/acorn) |
| `acorn-import-attributes` | 1.9.5 | 開發 | MIT | [npm](https://www.npmjs.com/package/acorn-import-attributes) |
| `ansi-styles` | 4.3.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/ansi-styles) |
| `assert` | 2.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/assert) |
| `async-retry` | 1.3.3 | 開發 | MIT | [npm](https://www.npmjs.com/package/async-retry) |
| `available-typed-arrays` | 1.0.7 | 開發 | MIT | [npm](https://www.npmjs.com/package/available-typed-arrays) |
| `balanced-match` | 4.0.4 | 開發 | MIT | [npm](https://www.npmjs.com/package/balanced-match) |
| `brace-expansion` | 5.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/brace-expansion) |
| `call-bind` | 1.0.9 | 開發 | MIT | [npm](https://www.npmjs.com/package/call-bind) |
| `call-bind-apply-helpers` | 1.0.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/call-bind-apply-helpers) |
| `call-bound` | 1.0.4 | 開發 | MIT | [npm](https://www.npmjs.com/package/call-bound) |
| `chalk` | 4.1.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/chalk) |
| `chance` | 1.1.13 | 開發 | MIT | [npm](https://www.npmjs.com/package/chance) |
| `char-regex` | 1.0.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/char-regex) |
| `charenc` | 0.0.2 | 開發 | BSD-3-Clause | [npm](https://www.npmjs.com/package/charenc) |
| `class-validator` | 0.14.3 | 開發 | MIT | [npm](https://www.npmjs.com/package/class-validator) |
| `color-convert` | 2.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/color-convert) |
| `color-name` | 1.1.4 | 開發 | MIT | [npm](https://www.npmjs.com/package/color-name) |
| `commander` | 12.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/commander) |
| `commander` | 9.5.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/commander) |
| `cross-spawn` | 7.0.6 | 開發 | MIT | [npm](https://www.npmjs.com/package/cross-spawn) |
| `crypt` | 0.0.2 | 開發 | BSD-3-Clause | [npm](https://www.npmjs.com/package/crypt) |
| `deep-is` | 0.1.4 | 開發 | MIT | [npm](https://www.npmjs.com/package/deep-is) |
| `define-data-property` | 1.1.4 | 開發 | MIT | [npm](https://www.npmjs.com/package/define-data-property) |
| `define-properties` | 1.2.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/define-properties) |
| `dunder-proto` | 1.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/dunder-proto) |
| `env-paths` | 4.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/env-paths) |
| `es-define-property` | 1.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/es-define-property) |
| `es-errors` | 1.3.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/es-errors) |
| `es-object-atoms` | 1.1.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/es-object-atoms) |
| `eslint-scope` | 8.4.0 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/eslint-scope) |
| `eslint-visitor-keys` | 4.2.1 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/eslint-visitor-keys) |
| `esprima` | 4.0.1 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/esprima) |
| `esrecurse` | 4.3.0 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/esrecurse) |
| `estraverse` | 5.3.0 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/estraverse) |
| `esutils` | 2.0.3 | 開發 | BSD-2-Clause | [npm](https://www.npmjs.com/package/esutils) |
| `execa` | 5.1.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/execa) |
| `fast-deep-equal` | 3.1.3 | 開發 | MIT | [npm](https://www.npmjs.com/package/fast-deep-equal) |
| `fast-levenshtein` | 2.0.6 | 開發 | MIT | [npm](https://www.npmjs.com/package/fast-levenshtein) |
| `for-each` | 0.3.5 | 開發 | MIT | [npm](https://www.npmjs.com/package/for-each) |
| `function-bind` | 1.1.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/function-bind) |
| `generator-function` | 2.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/generator-function) |
| `get-intrinsic` | 1.3.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/get-intrinsic) |
| `get-proto` | 1.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/get-proto) |
| `get-stream` | 6.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/get-stream) |
| `glob` | 14.0.6 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/glob) |
| `gopd` | 1.2.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/gopd) |
| `has-flag` | 4.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/has-flag) |
| `has-property-descriptors` | 1.0.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/has-property-descriptors) |
| `has-symbols` | 1.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/has-symbols) |
| `has-tostringtag` | 1.0.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/has-tostringtag) |
| `hasown` | 2.0.4 | 開發 | MIT | [npm](https://www.npmjs.com/package/hasown) |
| `human-signals` | 2.1.0 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/human-signals) |
| `inherits` | 2.0.4 | 開發 | ISC | [npm](https://www.npmjs.com/package/inherits) |
| `inversify` | 7.11.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/inversify) |
| `is-arguments` | 1.2.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-arguments) |
| `is-buffer` | 2.0.5 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-buffer) |
| `is-buffer` | 1.1.6 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-buffer) |
| `is-callable` | 1.2.7 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-callable) |
| `is-generator-function` | 1.1.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-generator-function) |
| `is-nan` | 1.3.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-nan) |
| `is-node-process` | 1.2.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-node-process) |
| `is-regex` | 1.2.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-regex) |
| `is-safe-filename` | 0.1.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-safe-filename) |
| `is-stream` | 2.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-stream) |
| `is-typed-array` | 1.1.15 | 開發 | MIT | [npm](https://www.npmjs.com/package/is-typed-array) |
| `isexe` | 2.0.0 | 開發 | ISC | [npm](https://www.npmjs.com/package/isexe) |
| `jose` | 5.10.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/jose) |
| `js-string-escape` | 1.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/js-string-escape) |
| `levn` | 0.3.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/levn) |
| `libphonenumber-js` | 1.13.17 | 開發 | MIT | [npm](https://www.npmjs.com/package/libphonenumber-js) |
| `lru-cache` | 11.5.3 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/lru-cache) |
| `math-intrinsics` | 1.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/math-intrinsics) |
| `md5` | 2.3.0 | 開發 | BSD-3-Clause | [npm](https://www.npmjs.com/package/md5) |
| `merge-stream` | 2.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/merge-stream) |
| `mimic-fn` | 2.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/mimic-fn) |
| `minimatch` | 11.0.9 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/minimatch) |
| `minimatch` | 11.0.4 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/minimatch) |
| `minipass` | 7.1.3 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/minipass) |
| `npm-run-path` | 4.0.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/npm-run-path) |
| `object-is` | 1.1.6 | 開發 | MIT | [npm](https://www.npmjs.com/package/object-is) |
| `object-keys` | 1.1.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/object-keys) |
| `object.assign` | 4.1.7 | 開發 | MIT | [npm](https://www.npmjs.com/package/object.assign) |
| `onetime` | 5.1.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/onetime) |
| `optionator` | 0.8.3 | 開發 | MIT | [npm](https://www.npmjs.com/package/optionator) |
| `os-paths` | 4.4.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/os-paths) |
| `path-key` | 3.1.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/path-key) |
| `path-scurry` | 3.0.0 | 開發 | BlueOak-1.0.0 | [npm](https://www.npmjs.com/package/path-scurry) |
| `possible-typed-array-names` | 1.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/possible-typed-array-names) |
| `prelude-ls` | 1.1.2 | 開發 | MIT（npm registry 中繼資料） | [npm](https://www.npmjs.com/package/prelude-ls) |
| `process` | 0.11.10 | 開發 | MIT | [npm](https://www.npmjs.com/package/process) |
| `reflect-metadata` | 0.2.2 | 開發 | Apache-2.0 | [npm](https://www.npmjs.com/package/reflect-metadata) |
| `retry` | 0.13.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/retry) |
| `safe-regex-test` | 1.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/safe-regex-test) |
| `set-function-length` | 1.2.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/set-function-length) |
| `shebang-command` | 2.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/shebang-command) |
| `shebang-regex` | 3.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/shebang-regex) |
| `signal-exit` | 3.0.7 | 開發 | ISC | [npm](https://www.npmjs.com/package/signal-exit) |
| `source-map` | 0.6.1 | 開發 | BSD-3-Clause | [npm](https://www.npmjs.com/package/source-map) |
| `string-template` | 1.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/string-template) |
| `stringz` | 2.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/stringz) |
| `strip-final-newline` | 2.0.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/strip-final-newline) |
| `supports-color` | 7.2.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/supports-color) |
| `throttleit` | 2.1.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/throttleit) |
| `tslib` | 2.8.1 | 開發 | 0BSD | [npm](https://www.npmjs.com/package/tslib) |
| `type-check` | 0.3.2 | 開發 | MIT | [npm](https://www.npmjs.com/package/type-check) |
| `undici` | 6.29.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/undici) |
| `util` | 0.12.5 | 開發 | MIT | [npm](https://www.npmjs.com/package/util) |
| `validator` | 13.15.35 | 開發 | MIT | [npm](https://www.npmjs.com/package/validator) |
| `which` | 2.0.2 | 開發 | ISC | [npm](https://www.npmjs.com/package/which) |
| `which-typed-array` | 1.1.24 | 開發 | MIT | [npm](https://www.npmjs.com/package/which-typed-array) |
| `word-wrap` | 1.2.5 | 開發 | MIT | [npm](https://www.npmjs.com/package/word-wrap) |
| `xdg-app-paths` | 5.5.1 | 開發 | MIT | [npm](https://www.npmjs.com/package/xdg-app-paths) |
| `xdg-portable` | 7.3.0 | 開發 | MIT | [npm](https://www.npmjs.com/package/xdg-portable) |
| `zod` | 4.1.11 | 開發 | MIT | [npm](https://www.npmjs.com/package/zod) |

> 套件若有巢狀多版本，本表依名稱與版本去重列出；完整路徑與 integrity 以 `app/package-lock.json` 為準。若此表與套件實際 LICENSE 有差異，以套件發佈物原文為準。
