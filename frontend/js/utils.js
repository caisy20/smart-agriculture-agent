// js/utils.js — Toast 轻提示 / 模态框 / 时间格式化工具
// 依赖：无（DOM 运行时访问）。

// 当前时刻 HH:MM（任务与事件记录通用）
function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

    /**
     * ============================================================================
     * 2. 轻提示 Toast & 模态框工具（零 alert/confirm，零外部依赖）
     * ============================================================================
     */
    function showToast(msg, type = 'success') {
      const stack = document.getElementById('toast-stack');
      const item = document.createElement('div');
      const themes = {
        success: { dot: 'bg-emerald-500', border: 'border-emerald-200' },
        warn:    { dot: 'bg-amber-500',  border: 'border-amber-300' },
        danger:  { dot: 'bg-red-500',    border: 'border-red-300' },
        info:    { dot: 'bg-sky-500',    border: 'border-sky-200' },
      };
      const t = themes[type] || themes.info;
      // 浅色毛玻璃胶囊：小圆点 + 状态色描边，深色文字
      item.className = `bg-white/95 backdrop-blur text-slate-700 text-[13px] font-medium px-4 py-2.5 rounded-full shadow-md border ${t.border} flex items-center gap-2.5 max-w-[92vw] transition-all duration-200 opacity-0 -translate-y-2`;
      item.innerHTML = `<span class="w-2 h-2 rounded-full ${t.dot} flex-shrink-0"></span><span>${msg}</span>`;
      stack.appendChild(item);
      requestAnimationFrame(() => item.classList.remove('opacity-0', '-translate-y-2'));
      setTimeout(() => {
        item.classList.add('opacity-0', '-translate-y-2');
        setTimeout(() => item.remove(), 220);
      }, 3600);
    }

    function openModal(title, bodyHtml, onConfirm) {
      const backdrop = document.getElementById('modal-backdrop');
      document.getElementById('modal-title').textContent = title;
      document.getElementById('modal-body').innerHTML = bodyHtml;
      const footer = document.getElementById('modal-footer');
      footer.innerHTML = `
        <button id="modal-cancel" class="px-3.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer">取消</button>
        <button id="modal-confirm" class="px-4 py-1.5 rounded-lg bg-[#2e7d32] hover:bg-[#246627] text-white font-semibold cursor-pointer">确认</button>
      `;
      backdrop.classList.remove('hidden');
      backdrop.classList.add('flex');

      const close = () => {
        backdrop.classList.add('hidden');
        backdrop.classList.remove('flex');
      };
      document.getElementById('modal-close-btn').onclick = close;
      document.getElementById('modal-cancel').onclick = close;
      document.getElementById('modal-confirm').onclick = () => {
        if (onConfirm) onConfirm();
        close();
      };
    }
