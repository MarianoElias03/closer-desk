// "Are you sure?" as Closer Desk's own pop-up instead of the browser's: await ask(message) is true on Yes.
// Deleting and other things you can't take back get a red Yes; ask(..., { danger: false }) a normal one.
export const asking = $state({ open: false, message: '', yes: 'Yes', no: 'No', danger: true, title: '', typeToConfirm: '' });
let settle = null;

/** Ask, and wait for Yes (true) or No (false). */
// typeToConfirm: a word they must type before Yes works (for things that wipe data for good)
export function ask(message, { yes = 'Yes, delete', no = 'No', danger = true, title = '', typeToConfirm = '' } = {}) {
  settle?.(false); // a question still open counts as No
  Object.assign(asking, { open: true, message, yes, no, danger, title, typeToConfirm });
  return new Promise((resolve) => (settle = resolve));
}
export function answer(v) {
  asking.open = false;
  const s = settle;
  settle = null;
  s?.(v);
}
