// How to keep the app handy, for the device and browser it is open in. Empty once it is opened from its own icon.
export function installSteps() {
  const { userAgent: ua, maxTouchPoints } = navigator, mac = /Mac/.test(ua);
  if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) return '';
  if (/iPhone|iPad/.test(ua) || (mac && maxTouchPoints > 1)) return 'Tap Share, then “Add to Home Screen”. If you can’t see it, open this page in Safari first.';   // an iPad says it is a Mac
  if (/SamsungBrowser/.test(ua)) return 'Tap the ☰ menu, then “Add page to”, then “Home screen”.';
  if (/Android/.test(ua)) return 'Tap the ⋮ menu, then “Add to Home screen”.';
  if (/Chrome/.test(ua)) return 'Open the browser’s menu and install the app, or bookmark this page.';
  if (mac && !/Firefox/.test(ua)) return 'Choose File, then “Add to Dock”.';
  return `Bookmark this page: press ${mac ? '⌘' : 'Ctrl'} D.`;
}
