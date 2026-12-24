# 桌面待办（checklist）

一个常驻桌面的极简待办小窗：记事、打勾完成、细条进度条、拖动、置顶 / 置底。
基于 Electron，界面用原生 HTML / CSS / JS，无打包器。

淡黄底 + 低饱和橙色顶栏；默认窗口比例 长:宽 = 4:2（560×280），可自由拖动缩放，位置和尺寸自动记住。

## 功能

- **记事**：底部输入框输入后回车或点 `+` 添加；每条卡片宽高一致，超过两行自动折叠，点击文字展开 / 收起
- **打勾完成**：点左侧圆圈，整条文字先逐行被划去（动效），随后滑出列表进入「已完成」；在已完成里再点圆圈可恢复
- **细条进度条**：每条下方有分段进度条，点第 N 段填到 N×步长，点已满的段回退一段；点满自动完成任务
  - 步长（每次点击权重）可在设置里选：10% / 20% / 25% / 50%
- **已完成面板**：点顶栏 ✓ 图标打开，全页覆盖整个小窗；左上角箭头收起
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

## 操作与设置

| 操作 | 方式 |
| --- | --- |
| 添加待办 | 底部输入框输入后回车，或点 `+` |
| 完成 / 恢复 | 点卡片左侧圆圈 |
| 调整进度 | 点进度条的某一分段（点已满段回退） |
| 展开全文 | 点击卡片文字 |
| 查看已完成 | 顶栏 ✓ 图标 |
| 设置 | 顶栏齿轮图标：窗口层级 / 进度步长 / 折叠栏 / 开机自启 / 清空已完成 |
| 最小化 / 关闭 | 顶栏 — / × |
| 拖动 / 缩放窗口 | 拖动顶部标题栏 / 拖动窗口边缘 |

## 数据存储

- 待办与设置：`%APPDATA%\desktop-todo-widget\todos.json`
- 窗口位置尺寸：`%APPDATA%\desktop-todo-widget\bounds.json`
- 删除该目录即可重置全部数据

## 图标

图标源图在 `assets/icon-src.png`（1536×1536 透明底），`tools/make-icon.js` 负责生成各尺寸图标：

1. 按 alpha 取最大连通域作为主体（自动排除角落水印等独立元素）
2. 裁成正方形（四周留约 3% 边距）→ `assets/icon-clean.png`
3. 预乘 alpha 面积平均降采样 16~256px → `assets/icon.ico`（`icon-256.png` 为 256 预览）

换图流程：替换 `assets/icon-src.png` → `node tools/make-icon.js` → 刷新 Windows 图标缓存（必要时重启资源管理器）。

## 项目结构

```
├─ main.js             Electron 主进程（窗口、持久化、窗口层级、自测）
├─ preload.js          预加载脚本（contextBridge 暴露 API）
├─ renderer/           界面（index.html / style.css / app.js）
├─ assets/             图标源图与生成产物
├─ tools/make-icon.js  图标生成脚本
├─ set-bottom.ps1      置底辅助脚本（Win32 SetWindowPos）
├─ make-shortcut.ps1   创建桌面快捷方式
├─ start.cmd / install.cmd
└─ check-pixels.js     自测截图校验
```

## 自测

```bash
npm run smoke            # 打开窗口跑 24 项功能断言 + 截图，输出 SMOKE_OK 后退出
node check-pixels.js     # 校验 smoke.png：透明圆角、2:1 比例、淡黄底、橙色顶栏
```

## 说明与限制

- 仅在 Windows 上测试；置底、快捷方式、图标生成脚本均为 Windows 专用。
- 「置底」= 位于所有普通窗口之下、桌面（壁纸与图标）之上：可见、可点击；点击时会临时浮到最前，失焦后自动沉回底部。Windows 11 上桌面图标窗口会拦截整屏鼠标点击，无法做到“在图标之下且可点击”，故不采用嵌入 Progman 的方案。
- 开机自启在开发模式下指向 electron.exe；打包成 exe 后才指向应用本体。

## License

MIT
