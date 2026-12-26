# 桌面待办（checklist）

一个常驻桌面的极简待办小窗：记事、打勾完成、细条进度条、拖动、置顶 / 置底。
基于 Electron，界面用原生 HTML / CSS / JS，无打包器。

淡黄底 + 低饱和橙色顶栏；默认窗口比例 长:宽 = 4:2（560×280），可自由拖动缩放，位置和尺寸自动记住。

## 功能

- **记事**：底部输入框输入后回车或点 `+` 添加；每条卡片宽高一致，超过两行自动折叠，点击文字展开 / 收起
- **打勾完成**：点左侧圆圈，整条文字先逐行被划去（动效），随后滑出列表进入「已完成」；在已完成里再点圆圈可恢复，进度回到完成前的值
- **编辑**：双击卡片文字（或右键菜单「编辑」）进入行内编辑，回车保存、Esc 取消
- **拖拽排序**：按住卡片上下拖动调整顺序；右键菜单也可「置顶」
- **提醒与桌面通知**：右键卡片「设置提醒…」选择时间，进度条旁显示 ⏰ 标记（到期变红）；到点弹出系统桌面通知
- **右键菜单**：编辑 / 置顶 / 设置提醒… / 清除提醒 / 删除（已完成卡片：恢复 / 编辑 / 删除）
- **系统托盘与快捷键**：关闭按钮隐藏到系统托盘（托盘菜单：显示待办 / 退出），单击托盘图标显示窗口；全局快捷键 `Ctrl+Alt+T` 唤起 / 隐藏
- **细条进度条**：每条下方有分段进度条，点第 N 段填到 N×步长，点已满的段回退一段；点满自动完成任务
  - 步长（每次点击权重）可在设置里选：10% / 20% / 25% / 50%
- **已完成面板**：点顶栏 ✓ 图标打开，全页覆盖整个小窗；左上角箭头收起
- **收起为悬浮球**：点顶栏悬浮球图标，窗口缩成一个 64px 圆形悬浮球，中央显示未完成待办数量；悬浮球可自由拖动（记住位置）、始终置顶；单击悬浮球（未拖动）即展开回原窗口并恢复原来的位置与层级
- **折叠栏（可选）**：设置里开启后，已完成面板变为常驻右侧的折叠栏（默认关闭）
- **窗口层级**：置顶（默认）/ 普通 / 置底 三档
- **拖动与记忆**：按住顶部标题栏拖动，位置、尺寸自动保存
- **删除**：悬停卡片右上角出现 `×`，点两次确认；设置里可「清空已完成」
- **开机自启**：设置里开关

## 快速开始

环境要求：Windows 10/11，Node.js ≥ 18，npm。

```bash
git clone https://github.com/Whisper303/checklist.git
cd checklist
npm install
npm start
```

Windows 下也可以直接双击：

- `install.cmd`：首次安装依赖
- `start.cmd`：启动应用（控制台一闪即关）
- `make-shortcut.ps1`：在桌面创建带图标的「桌面待办」快捷方式

> 若启动失败，查看项目目录下的 `error.log`（异常会自动写入）。

## 打包成 exe

```bash
npm run package
```

产物在 `release\桌面待办-win32-x64\`，双击其中的 `桌面待办.exe` 即可运行（整个文件夹一起分发，无需 Node / npm）。

- 打包使用本机 Electron 缓存；GitHub 下载慢时可附加 `--electron-zip-dir=<缓存目录>` 离线打包
- 打包版与开发版共用同一份数据（`%APPDATA%\desktop-todo-widget` 与本地 MySQL 实例）
- `release/` 已加入 `.gitignore`，不随仓库提交

### 安装包 / 单文件便携版

```bash
npm run dist
```

用 electron-builder 生成（输出到 `release-installer\`，已加入 `.gitignore`）：

- `桌面待办-Setup-0.1.0.exe`：NSIS 安装向导，可选安装目录，自动创建桌面与开始菜单快捷方式
- `桌面待办-Portable-0.1.0.exe`：单文件便携版，双击即用

> 构建时若下载工具很慢，可走镜像：`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ npm run dist`（PowerShell 用 `$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"` 后执行 `npm run dist`）。

## 操作与设置

| 操作 | 方式 |
| --- | --- |
| 添加待办 | 底部输入框输入后回车，或点 `+` |
| 完成 / 恢复 | 点卡片左侧圆圈 |
| 调整进度 | 点进度条的某一分段（点已满段回退） |
| 展开全文 | 点击卡片文字 |
| 编辑文字 | 双击卡片文字，或右键 → 编辑；回车保存，Esc 取消 |
| 调整顺序 | 按住卡片上下拖动，或右键 → 置顶 |
| 设置提醒 | 右键卡片 → 设置提醒…（到点弹桌面通知） |
| 显示 / 隐藏 | 全局快捷键 `Ctrl+Alt+T`；顶栏 × 隐藏到系统托盘，托盘菜单「退出」才真正退出 |
| 查看已完成 | 顶栏 ✓ 图标 |
| 设置 | 顶栏齿轮图标：窗口层级 / 进度步长 / 折叠栏 / 开机自启 / 清空已完成 |
| 最小化 / 关闭 | 顶栏 — / × |
| 收起为悬浮球 | 顶栏悬浮球图标 → 缩成圆形小球；拖动小球移动位置，单击小球展开回完整窗口 |
| 拖动 / 缩放窗口 | 拖动顶部标题栏 / 拖动窗口边缘 |

## 数据存储

待办与设置保存在本地轻量 MySQL 实例中（Electron 主进程通过 `mysql2` 直连）：

- 实例：`127.0.0.1:3307`，用户 `root`（免密码），库名 `checklist`
- 首次启动会用本机已安装的 MySQL 8 `mysqld` 在独立数据目录（`%LOCALAPPDATA%\desktop-todo-widget\mysql-data`）自动初始化并后台拉起这个小实例，不触碰系统里已有的 MySQL 服务
- 数据表：`todos`（id / text / progress / done / done_at / position / created_at / updated_at）、`settings`（k / v，设置 JSON 与 seeded 标记）
- 首次连上数据库时会把旧的 `%APPDATA%\desktop-todo-widget\todos.json` 自动迁移进来；如果本机没有可用的 MySQL，会自动回退为读写 `todos.json`，功能不受影响
- 窗口位置尺寸仍存在 `%APPDATA%\desktop-todo-widget\bounds.json`
- 可通过环境变量覆盖：`TODO_MYSQL_HOME`（MySQL 安装目录）、`TODO_MYSQL_PORT`、`TODO_MYSQL_USER`、`TODO_MYSQL_DATA`

## 图标

图标源图在 `assets/icon-src.png`（1536×1536 透明底），`tools/make-icon.js` 负责生成各尺寸图标：

1. 按 alpha 取最大连通域作为主体（自动排除角落水印等独立元素）
2. 裁成正方形（四周留约 3% 边距）→ `assets/icon-clean.png`
3. 预乘 alpha 面积平均降采样 16~256px → `assets/icon.ico`（`icon-256.png` 为 256 预览）

换图流程：替换 `assets/icon-src.png` → `node tools/make-icon.js` → 刷新 Windows 图标缓存（必要时重启资源管理器）。

## 项目结构

```
├─ main.js             Electron 主进程（窗口、持久化、窗口层级）
├─ db.js               轻量 MySQL 实例管理与数据访问（主进程直连）
├─ preload.js          预加载脚本（contextBridge 暴露 API）
├─ renderer/           界面（index.html / style.css / app.js）
├─ assets/             图标源图与生成产物
├─ tools/make-icon.js  图标生成脚本
├─ set-bottom.ps1      置底辅助脚本（Win32 SetWindowPos）
├─ make-shortcut.ps1   创建桌面快捷方式
├─ start.cmd / install.cmd
└─ CHANGELOG.md        更新说明
```

## 说明与限制

- 仅在 Windows 上测试；置底、快捷方式、图标生成脚本均为 Windows 专用。
- 「置底」= 位于所有普通窗口之下、桌面（壁纸与图标）之上：可见、可点击；点击时会临时浮到最前，失焦后自动沉回底部。Windows 11 上桌面图标窗口会拦截整屏鼠标点击，无法做到“在图标之下且可点击”，故不采用嵌入 Progman 的方案。
- 开机自启在开发模式下指向 electron.exe；打包成 exe 后才指向应用本体。
- 数据库：默认使用本机 MySQL 8 的 `mysqld`（默认路径 `C:\Program Files\MySQL\MySQL Server 8.0`）另起 3307 端口的轻量实例；找不到可用 MySQL 时自动回退本地 JSON。

## 更新说明

见 [CHANGELOG.md](CHANGELOG.md)（v0.1.0：待办小窗、打勾划字动效、细条进度条、悬浮球、置顶/置底、折叠栏）。

## License

MIT
