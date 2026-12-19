export const detectMobilePlatform = (userAgent = '', touchPoints = 0) => {
  const value = String(userAgent).toLowerCase();
  if (/iphone|ipad|ipod/.test(value) || (/macintosh/.test(value) && touchPoints > 1)) return 'ios';
  if (/android/.test(value)) return 'android';
  return 'other';
};
