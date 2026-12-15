// Download systems, app stores and file sizes for the project form.
// The same lists as the website's catalog.js: change both together.

// Platforms a download can be for. "os" groups them for picking the right file for a visitor.
export const PLATFORMS = {
  'mac-arm': { os: 'mac', arch: 'arm', label: 'Mac with Apple silicon', short: 'Apple silicon (M1 and later)' },
  'mac-intel': { os: 'mac', arch: 'x86', label: 'Mac with Intel', short: 'Intel processor' },
  'mac-universal': { os: 'mac', label: 'Mac', short: 'Apple silicon and Intel' },
  'windows-x64': { os: 'windows', arch: 'x86', label: 'Windows', short: '64-bit' },
  'windows-arm': { os: 'windows', arch: 'arm', label: 'Windows on Arm', short: 'Arm64' },
  'linux-appimage': { os: 'linux', label: 'Linux', short: 'AppImage, most distributions' },
  'linux-deb': { os: 'linux', label: 'Linux (.deb)', short: 'Ubuntu, Debian, Mint' },
  'linux-rpm': { os: 'linux', label: 'Linux (.rpm)', short: 'Fedora, openSUSE' },
  'android-apk': { os: 'android', label: 'Android', short: 'APK file' },
  'ios': { os: 'ios', label: 'iPhone and iPad', short: 'iOS' },
  'web': { os: 'web', label: 'Web', short: 'Runs in the browser' },
  'other': { os: 'other', label: 'Download', short: '' },
};


export const STORES = {
  app_store: { label: 'App Store', lead: 'Download on the', os: 'ios' },
  mac_app_store: { label: 'Mac App Store', lead: 'Download on the', os: 'mac' },
  google_play: { label: 'Google Play', lead: 'Get it on', os: 'android' },
  microsoft_store: { label: 'Microsoft Store', lead: 'Get it from', os: 'windows' },
  web_app: { label: 'Open the web app', lead: 'Use it in your browser', os: 'web' },
};

export const formatBytes = bytes => {
  const n = Number(bytes);
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
};
