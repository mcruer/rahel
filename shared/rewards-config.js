// Where the wheel's rewards come from.
//
// Geordie keeps the rewards in one Google Drive folder (shared as "anyone
// with the link can view"). Inside it:
//   a folder named  Family    (photos)
//   a folder named  Cats      (photos)
//   a folder named  Strange   (AI-ified photos)
//   a folder named  Yucky     (photos of disgusting bathrooms)
//   a Google Sheet named  Affirmations   (one affirmation per row, column A)
//   a Google Sheet named  Stories        (title in column A, story in column B,
//                                         and, if you like, a link to read
//                                         more in column C)
//   a photo named   Prisoner...      (optional: the prisoner behind bars in
//                                    the yucky round)
// Folder and sheet names are matched without caring about capitals.
//
// apiKey: a Google API key with the Google Drive API switched on, restricted
//   to this site's address (https://mcruer.github.io/*). Restricted like this,
//   it is safe to keep in public code.
// root: the main folder's address, scrambled with the passphrase. Make it in
//   the game: Settings, tap the version number five times, then "Scramble
//   folder link". Until it is filled in, the photo slices show a friendly
//   "nothing here yet" message and the story slices use the built-in stories.
export const REWARDS = {
  apiKey: 'AIzaSyA_zwhPBEIznoWT7PZkrMVcxBMnnVxMUS8',
  root: 'eXuZWVUMWUUvez2VjVk2XBVdxOIuMVkhYDoP5msXDF+yvNWJsBIpGoqTeYBHwWQOd4/m/hovMTLIzHhNjnBPZZuKEz8omdJYb2ONdBI=',
};
