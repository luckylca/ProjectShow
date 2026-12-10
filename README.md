# 卢城安 · 项目与文档

个人工程作品集，采用暖白底、细线网格、黑色排版与红色点缀的瑞士平面设计风格。纯 HTML / CSS / JavaScript，无构建步骤，可直接部署到 GitHub Pages。

## 本地预览

在仓库根目录执行：

```sh
python -m http.server 8000 --bind 127.0.0.1
```

打开 http://127.0.0.1:8000/ 。也可以直接用浏览器打开 `index.html`。

## 内容维护

- `index.html`：个人简介、项目及技术文档列表。项目行的 `data-category` 支持空格分隔的多个分类。
- `project1.html` 至 `project5.html`：项目技术说明与演示。第五个为七月具身实习期间的 R1 Pro 快递分拣与 Evo-RLT 策略优化项目。
- `docs/`：由两份 Word 文档转换的 Markdown、在线阅读页和 `media/` 配图。
- `documents.css`：文档阅读、目录、代码高亮与代码工具栏样式。
- `article/`：项目技术文档与介绍，由对应项目详情页的下载入口引用。
- `asset/`：项目原有图片和视频。
- `asset/r1-pro-parcel-sorting-1.25x.mp4`：已选定的 R1 Pro 真机演示，裁剪去字幕、静音、1.25 倍速；播放时无需再次设置加速。
- `style.css`：首页及详情页共享的响应式样式。
- `experience.js`：筛选、资料摘要弹窗与返回顶部。资料摘要维护在 `documents` 对象中，链接从对应文档行读取。

新增文档时，同时更新 Markdown、对应在线阅读页、首页索引行、资料摘要与总数。当前文档显示的 `2026.12.10` 为 Markdown 转换与整理日期。

代码块提供语法高亮、语言和行数标签、复制、自动换行与长代码展开。复制保留原始代码内容和缩进。文档中的原生行内公式转换为 LaTeX 并在网页中以 MathML 显示；图片形式的公式和图表保留原图。RoboTwin 文档末尾未附文件的视频章节已按要求删除。

页面在禁用 JavaScript 时仍展示全部项目和原文下载链接；支持键盘操作、原生对话框焦点管理与减少动态效果偏好。字体使用 Inter / JetBrains Mono，并提供系统字体回退。飞镖项目的代码高亮使用 Prism CDN；网络不可用时仍可阅读原始代码。

## 验证

```sh
node --check experience.js
node experience-smoke.mjs
```

浏览器检查需要 Node.js 22+ 和本机 Chrome，可用 `CHROME_PATH` 指定 Chrome 可执行文件。检查包含桌面与手机布局、项目筛选、资料弹窗的键盘操作、原文下载、详情页导航及禁用 JavaScript 的回退。截图默认保存在系统临时目录；可用 `SCREENSHOT_DIR` 指定输出目录。

首页项目展示顺序为 R1 Pro、飞镖系统、六轴机械臂、英雄系统、Go1；原有 HTML 文件名保持稳定，页面编号按展示顺序排列。
