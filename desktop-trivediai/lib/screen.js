'use strict';
// Takes a picture of the whole primary screen for Computer mode (the app's own overlay windows are hidden from it by content protection).
// Returns { shot (base64 JPEG, about 1280 wide), width, height (REAL pixels: the size in points times the Windows scale, e.g. 150%) }.
async function capture({ desktopCapturer, screen }) {
  const d = screen.getPrimaryDisplay(), sf = d.scaleFactor || 1;
  const width = Math.round(d.size.width * sf), height = Math.round(d.size.height * sf);
  const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } });
  const src = srcs.find(s => String(s.display_id) === String(d.id)) || srcs[0];
  if (!src) throw new Error('Could not take a picture of the screen.');
  let img = src.thumbnail;
  const s = img.getSize();
  if (!s.width) throw new Error('The screen picture was empty. Is the screen locked or asleep?');
  if (s.width > 1280) img = img.resize({ width: 1280, quality: 'good' });
  return { shot: img.toJPEG(60).toString('base64'), width, height };
}
module.exports = { capture };
