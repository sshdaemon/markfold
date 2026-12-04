const TASK_MARK = /^\[([ xX])\]\s+/;

/** Turns list items that start with `[ ]` or `[x]` into read-only checkboxes. */
export function addTaskBoxes(root: ParentNode): void {
  for (const item of root.querySelectorAll('li')) {
    const holder = item.firstElementChild?.tagName === 'P' ? item.firstElementChild : item;
    const first = holder.firstChild;
    if (first?.nodeType !== Node.TEXT_NODE) continue;
    const text = first.nodeValue ?? '';
    const mark = TASK_MARK.exec(text);
    if (!mark) continue;
    first.nodeValue = text.slice(mark[0].length);
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.disabled = true;
    box.checked = mark[1] !== ' ';
    holder.prepend(box, ' ');
    item.classList.add('mf-task');
  }
}
