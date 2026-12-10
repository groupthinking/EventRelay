import type { AppBuilderSopStep } from './emit-app-builder-sandbox';

export function mountChecklist(host: HTMLElement, options: {
  steps: readonly AppBuilderSopStep[];
  progressKey: string;
  onSeek?: (seconds: number) => void;
}) {
  const key = 'uvai:browser-checklist:v1:' + options.progressKey;
  const completed = new Set<number>();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(saved)) {
      for (const n of saved) if (Number.isInteger(n) && n >= 0 && n < options.steps.length) completed.add(n);
    }
  } catch { /* Private browsing or invalid storage: continue with empty progress. */ }
  const list = document.createElement('ol');
  list.className = 'grid gap-3';
  options.steps.forEach((step, index) => {
    const row = document.createElement('li');
    const label = document.createElement('label');
    label.className = 'flex items-start gap-2 text-sm';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = completed.has(index);
    input.addEventListener('change', () => {
      if (input.checked) completed.add(index);
      else completed.delete(index);
      try { localStorage.setItem(key, JSON.stringify([...completed])); } catch { /* Keep in-session interaction usable. */ }
    });
    const title = document.createElement('span');
    title.textContent = step.title;
    label.append(input, title);
    row.append(label);
    if (step.description) {
      const detail = document.createElement('p');
      detail.className = 'text-xs';
      detail.textContent = step.description;
      row.append(detail);
    }
    const seconds = step.timestamp;
    if (seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 && options.onSeek) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'uvai-btn mt-1';
      const stamp = Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
      button.textContent = 'Jump to ' + stamp + ' in the video';
      button.addEventListener('click', () => options.onSeek?.(seconds));
      row.append(button);
    }
    list.append(row);
  });
  host.replaceChildren(list);
}
