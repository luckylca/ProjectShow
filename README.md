# 卢城安 · 项目与文档

个人工程作品集，采用暖白底、细线网格、黑色排版与红色点缀的瑞士平面设计风格。纯 HTML / CSS / JavaScript，无构建步骤，可直接部署到 GitHub Pages。

## 本地预览

在仓库根目录执行：

```sh
python -m http.server 8000 --bind 127.0.0.1
```

打开 http://127.0.0.1:8000/ 。也可以直接用浏览器打开 `index.html`。

## 内容维护

- `index.html`：个人简介、项目索引及文档索引。项目行的 `data-category` 支持空格分隔的多个分类。
- `project1.html` 至 `project4.html`：项目技术说明与演示。
- `article/`：原始 Markdown 文档。文档行的下载链接直接指向这些文件。
- `asset/`：项目原有图片和视频。
- `style.css`：首页及详情页共享的响应式样式。
- `experience.js`：筛选、资料摘要弹窗与返回顶部。资料摘要维护在 `documents` 对象中，链接从对应文档行读取。

新增文档时，同时更新首页索引行、资料摘要、总数及真实修订日期。目前索引中的 `2026.06` 来自原始文档的 Git 修订记录。

页面在禁用 JavaScript 时仍展示全部项目和原文下载链接；支持键盘操作、原生对话框焦点管理与减少动态效果偏好。字体使用 Inter / JetBrains Mono，并提供系统字体回退。飞镖项目的代码高亮使用 Prism CDN；网络不可用时仍可阅读原始代码。

## 验证

```sh
node --check experience.js
node experience-smoke.mjs
```

浏览器检查需要 Node.js 22+ 和本机 Chrome，可用 `CHROME_PATH` 指定 Chrome 可执行文件。检查包含桌面与手机布局、项目筛选、资料弹窗的键盘操作、原文下载、详情页导航及禁用 JavaScript 的回退。截图默认保存在系统临时目录；可用 `SCREENSHOT_DIR` 指定输出目录。
