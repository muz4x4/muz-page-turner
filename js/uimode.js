// Simple / Full switch. Simple hides everything for adding and editing songs and sets,
// leaving what is needed to find songs, pick a gig and set, and play. Remembered on this device.
const KEY = 'mpt.uiMode';
export const isSimple = () => localStorage.getItem(KEY) === 'simple';
function apply() {
  document.body.classList.toggle('simple', isSimple());
  document.querySelectorAll('#modeSw button').forEach(b => {
    const on = b.dataset.m === (isSimple() ? 'simple' : 'full');
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  });
}
export function initUiMode(onChange) {
  apply();
  const sw = document.getElementById('modeSw');
  if (sw) sw.addEventListener('click', e => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    let m = b.dataset.m;
    if ((m === 'simple') === isSimple()) {
      // On a phone only the current mode shows (with ⇄): tapping it swaps.
      const other = sw.querySelector(`button[data-m="${m === 'simple' ? 'full' : 'simple'}"]`);
      if (other && other.offsetParent) return;
      m = m === 'simple' ? 'full' : 'simple';
    }
    localStorage.setItem(KEY, m);
    apply();
    onChange && onChange(isSimple());
  });
}
