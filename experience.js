/* Progressive enhancement: native links and document downloads work without JS. */
(() => {
  'use strict';

  const documents = {
    1: { title: 'RoboMaster 飞镖系统电控开发', description: '记录 BSP → Module → Application 三层解耦架构、C 风格面向对象模块、位掩码状态机，以及基于重力补偿的高精度伺服控制。包含电机初始化与底层控制代码。' },
    2: { title: '机械臂运动控制系统开发', description: '六轴机械臂运动控制的技术记录：基于 Pieper 准则的位置与姿态解耦、五次多项式轨迹生成，以及基于牛顿欧拉递归算法的全动力学前馈补偿。' },
    3: { title: 'RoboMaster 英雄自定义图传与客户端', description: '从 Jetson NX 上的 ROS 2 图像采集、160fps 弹道检测与压缩传输，到 Electron + Vue 跨平台客户端、可配置 HUD 与按键映射的完整工程记录。' },
    4: { title: '宇树 Go1 强化学习步态控制开发', description: '记录 MuJoCo 与 Gymnasium 仿真环境构建、49 维观测与 12 维力矩动作空间、相位振荡器步态先验，以及面向 Sim-to-Real 的动作平滑与复合奖励设计。' }
  };

  for (const group of document.querySelectorAll('[data-filter-group]')) {
    const projectGroup = group.dataset.filterGroup === 'projects';
    const rows = [...document.querySelectorAll(projectGroup ? '.project-row' : '.document-row')];
    const counter = document.getElementById(projectGroup ? 'project-count' : 'document-count');
    group.addEventListener('click', event => {
      const button = event.target.closest('button[data-filter]');
      if (!button || !group.contains(button)) return;
      for (const sibling of group.querySelectorAll('button')) sibling.setAttribute('aria-pressed', String(sibling === button));
      const filter = button.dataset.filter;
      let visible = 0;
      for (const row of rows) {
        const categories = projectGroup ? row.dataset.category.split(' ') : [row.dataset.format];
        row.hidden = filter !== 'all' && !categories.includes(filter);
        if (!row.hidden) visible++;
      }
      counter.textContent = `${String(visible).padStart(2, '0')} ${projectGroup ? 'PROJECTS' : 'DOCUMENTS'}`;
    });
  }

  const dialog = document.getElementById('document-preview');
  if (dialog && typeof dialog.showModal === 'function') {
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-document]');
      if (!button) return;
      const id = button.dataset.document;
      const item = documents[id];
      if (!item) return;
      document.getElementById('preview-label').textContent = `DOCUMENT D–0${id} / MD / 2026.06`;
      document.getElementById('preview-title').textContent = item.title;
      document.getElementById('preview-description').textContent = item.description;
      document.getElementById('preview-project').href = button.closest('.document-row').querySelector('.document-title').href;
      document.getElementById('preview-download').href = button.closest('.document-row').querySelector('.no-js-download').href;
      dialog.showModal();
    });
    dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
    // Only close a genuine click on the backdrop, including its outside edges.
    let backdropPress = false;
    const outside = event => {
      const box = dialog.getBoundingClientRect();
      return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    };
    dialog.addEventListener('pointerdown', event => { backdropPress = event.target === dialog && outside(event); });
    dialog.addEventListener('click', event => {
      if (backdropPress && event.target === dialog && outside(event)) dialog.close();
      backdropPress = false;
    });
    dialog.addEventListener('close', () => { backdropPress = false; });
  }

  const topButton = document.querySelector('.back-top');
  if (topButton) {
    let scheduled = false;
    const update = () => { topButton.hidden = window.scrollY < 360; scheduled = false; };
    window.addEventListener('scroll', () => {
      if (!scheduled) { scheduled = true; requestAnimationFrame(update); }
    }, { passive: true });
    topButton.addEventListener('click', () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
    update();
  }

  document.documentElement.classList.add('js-ready');
  if (dialog && typeof dialog.showModal !== 'function') {
    for (const button of document.querySelectorAll('.preview-button')) button.style.display = 'none';
    for (const link of document.querySelectorAll('.no-js-download')) link.style.display = 'block';
  }
})();
