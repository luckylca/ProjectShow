/* Progressive enhancement: native links and document downloads work without JS. */
(() => {
  'use strict';

  const documents = {
    1: { title: 'Proxy-ReCAP 复刻', description: '基于 OpenPI π0.5 与民间 ReCAP Fork，在 RoboTwin Cabinet 任务中完成基线训练、Rollout 采集、Advantage 标签生成和条件微调。保留对照评估结果、Value Proxy 局限与实验结论。' },
    2: { title: 'π0.5 × RoboTwin 训练与仿真评测流程', description: '从 AutoDL 环境配置、LeRobot 数据转换和 Smoke Test，到 π0.5 LoRA 正式训练、RoboTwin 仿真搭建与固定 Seed 评测。包含完整代码、训练图表和 Horizon 对照结果。' }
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
      const date = button.closest('.document-row').querySelector('time').textContent;
      document.getElementById('preview-label').textContent = `DOCUMENT D–0${id} / MD / ${date}`;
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

  // Source text stays untouched by syntax highlighting and display preferences.
  for (const block of document.querySelectorAll('[data-code-block]')) {
    const pre = block.querySelector('pre');
    const code = pre.querySelector('code');
    const wrap = block.querySelector('.code-wrap');
    const copy = block.querySelector('.code-copy');
    const expand = block.querySelector('.code-expand');
    let copyTimer;
    wrap.addEventListener('click', () => {
      const wrapped = block.classList.toggle('is-wrapped');
      wrap.setAttribute('aria-pressed', String(wrapped));
      wrap.textContent = wrapped ? '原行' : '换行';
    });
    copy.addEventListener('click', async () => {
      clearTimeout(copyTimer);
      let success = false;
      try {
        await navigator.clipboard.writeText(code.textContent);
        success = true;
      } catch {
        const area = document.createElement('textarea');
        area.value = code.textContent;
        area.style.cssText = 'position:fixed;left:-9999px;top:0;';
        document.body.append(area);
        area.select();
        success = document.execCommand('copy');
        area.remove();
        copy.focus({ preventScroll: true });
      }
      const label = copy.querySelector('.code-copy-label');
      label.textContent = success ? '已复制' : '重试';
      copy.classList.toggle('is-copied', success);
      block.querySelector('.code-feedback').textContent = success ? '代码已复制到剪贴板' : '复制失败，请选择代码后手动复制';
      copyTimer = setTimeout(() => { label.textContent = '复制'; copy.classList.remove('is-copied'); }, 2200);
    });
    expand?.addEventListener('click', () => {
      const expanded = block.classList.toggle('is-expanded');
      expand.setAttribute('aria-expanded', String(expanded));
      expand.querySelector('span').textContent = expanded ? '收起代码' : '展开完整代码';
      expand.lastElementChild.textContent = expanded ? '↑' : '↓';
      if (!expanded) {
        pre.scrollTop = 0;
        block.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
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
