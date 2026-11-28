# GameBox · 游戏存档管理器

> 把散落在各处的游戏存档统一保管起来：一键备份、多版本快照、随时回档，还能通过 WebDAV 同步到网盘。
>
> **Windows 桌面端（Electron） + Android 移动端（Capacitor）**

---

## 下载安装

安装包请到本仓库右侧的 **Releases** 页面下载，不放进 Git 仓库（Windows 包 146 MB，已超过 GitHub 单文件 100 MB 的限制）。

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows x64 | `GameBox-1.0.0-win-x64.zip` | 解压到任意目录，双击 `GameBox.exe` 运行，绿色免安装 |
| Android | `GameBox-android-1.0.0.apk` | 传输到手机安装，需允许「安装未知来源应用」 |

## 功能特性

- **存档纳管** —— 任意文件或整个文件夹都能加入保管库，记录平台、原始路径与备注。
- **快照备份** —— 每备份一次生成一个不可变快照：`<快照ID>/files/` 存文件本体，`meta.json` 存来源与时间。
- **一键回档** —— 可恢复回原始路径，也可恢复到指定目录；恢复前自动做一次安全备份，避免手滑覆盖。
- **版本策略** —— 可设置每个游戏最多保留多少个快照，超出后自动清理最旧的。
- **网盘同步** —— 直连 WebDAV（坚果云、群晖、自建 NAS 等），账号 + 应用密码即可，上传 / 下载 / 整库导出 / 整库导入。
- **平台自定义** —— 不内置平台列表，输入什么记什么，颜色按名称哈希自动分配。
- **双端同源** —— 移动端复用同一套页面与数据模型，桌面端与手机端都能管理存档。

## 数据保存在哪里

| 内容 | 位置 |
| --- | --- |
| 应用配置与索引 | Electron userData 目录下的 `store.json`（默认 `%APPDATA%\GameBox\store.json`） |
| 存档库（快照） | 默认 `文档\GameBox\SaveLibrary\<平台>\<游戏>\<快照ID>\files\`，可在设置里改 |
| 网盘远程结构 | `<WebDAV 根>/GameBox/entries/<平台>/<游戏>/<快照>/files/...` + `manifest.json` |

> 调试时可用环境变量 `GAMEBOX_USER_DATA` 指定另一个 userData 目录，避免污染日常数据。

## 从源码构建

### 桌面端（Electron）

需要 Node.js 18+：

```bash
npm install
npx electron .          # 直接以源码启动
npx electron-builder --win --x64   # 打包到 dist/
```

> `electron` 与 `electron-builder` 未写入 devDependencies，首次构建前请自行安装：
> `npm i -D electron electron-builder`

### Android 端（Capacitor 8）

需要 JDK 21 与 Android SDK：

```bash
cd mobile
npm install
npx cap sync android
cd android
gradlew.bat assembleDebug        # macOS / Linux 用 ./gradlew assembleDebug
```

产物在 `mobile/android/app/build/outputs/apk/debug/app-debug.apk`。正式包用 Android Studio 生成签名 APK。

## 项目结构

```text
gamebox/
├─ electron/                 # 桌面端主进程
│  ├─ main.js                # 窗口、生命周期、沙箱与 GPU 兼容处理
│  ├─ preload.js             # 安全桥接（contextIsolation）
│  ├─ ipc.js                 # 全部 IPC 通道（gbx:*）
│  └─ services/
│     ├─ store.js            # store.json 读写与结构迁移
│     ├─ library.js          # 快照创建 / 恢复 / 清理
│     ├─ cloud.js            # WebDAV 同步（PROPFIND / PUT / GET）
│     ├─ fsutil.js           # 文件工具：复制、大小、安全命名
│     └─ platforms.js        # 平台分类记忆与配色
├─ renderer/                 # 桌面端界面（原生 HTML/CSS/JS，无框架）
├─ mobile/                   # 安卓端：www 页面 + Capacitor 工程
│  ├─ www/                   # 与桌面端同源的移动版页面
│  └─ android/               # Capacitor 生成的 Android 工程
├─ assets/                   # 图标
└─ scripts/                  # 辅助脚本（asar 解包等）
```

## 技术栈

Electron · 原生 HTML/CSS/JavaScript（无前端框架） · `fast-xml-parser` 解析 WebDAV 的 PROPFIND 响应 · Capacitor 8 打包安卓端

## 关于凭据与隐私

- WebDAV 的账号与应用密码只保存在**本机**的 `store.json` 里，不会提交到仓库，也不会发往任何第三方服务。
- 同步时由客户端用 Basic Auth 直接连接你填写的网盘地址。
- 本应用没有服务端，不收集任何用户数据。

## 已知限制

- 目前只发布 Windows 与 Android 版本，macOS / Linux 未打包。
- 网盘同步仅支持 WebDAV 协议（不支持百度网盘、阿里云盘等私有协议盘）。
- 恢复与同步为整份文件复制，超大存档会占用相应磁盘与流量。

## 许可证

[MIT](LICENSE) © 2026 GameBox
