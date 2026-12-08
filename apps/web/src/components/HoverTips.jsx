import { useEffect } from 'react';

/**
 * App-wide hover tooltips. Any element with a `title` (icon buttons, badges, truncated text) or `data-tip`
 * gets a styled tooltip shortly after the pointer rests on it, instead of the slow native one.
 */
export default function HoverTips() {
  useEffect(() => {
    const tip = document.createElement('div');
    tip.className = 'vt-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    let target = null;
    let timer = null;

    const hide = () => {
      clearTimeout(timer);
      tip.removeAttribute('data-show');
      if (target?.dataset.tipTitle) {
        target.setAttribute('title', target.dataset.tipTitle);
        delete target.dataset.tipTitle;
      }
      target = null;
    };
    const place = () => {
      if (!target) return;
      const r = target.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      let left = r.left + r.width / 2 - t.width / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8));
      let top = r.bottom + 8;
      if (top + t.height > window.innerHeight - 8) top = r.top - t.height - 8;
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    };
    const over = (e) => {
      const el = e.target.closest?.('[title], [data-tip]');
      if (el === target) return;
      hide();
      if (!el) return;
      const text = el.getAttribute('data-tip') || el.getAttribute('title');
      if (!text?.trim()) return;
      target = el;
      if (el.hasAttribute('title')) {
        el.dataset.tipTitle = el.getAttribute('title'); // suppress the native tooltip while ours shows
        el.removeAttribute('title');
      }
      timer = setTimeout(() => {
        tip.textContent = text;
        tip.setAttribute('data-show', '');
        place();
      }, 350);
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mousedown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mousedown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
      tip.remove();
    };
  }, []);
  return null;
}
