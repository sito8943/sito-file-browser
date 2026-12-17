// Value of data-native-chrome on <html> while the window's own native chrome is on (see
// useNativeChrome): the platform whose title bar / material the CSS has to make room for.
export const NATIVE_CHROME_ATTRIBUTE = {
  MAC: "mac",
  WINDOWS: "windows",
} as const;
