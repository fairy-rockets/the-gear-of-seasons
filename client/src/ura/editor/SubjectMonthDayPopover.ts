export default function initSubjectMonthDayPopover(date: HTMLInputElement, menu: HTMLElement): void {
  const anchor = menu.parentElement!;
  const open = () => { menu.hidden = false; };
  const close = () => { menu.hidden = true; };

  // Tab で日時欄に来た場合も開く。パネルを開く操作で日時のキャレットは動かさない。
  date.addEventListener('focus', open);
  date.addEventListener('click', open);
  anchor.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !anchor.contains(event.relatedTarget)) {
      close();
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !anchor.contains(event.target)) {
      close();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229 && !menu.hidden) {
      event.preventDefault();
      date.focus();
      close();
    }
  });
  window.addEventListener('blur', close);
}
