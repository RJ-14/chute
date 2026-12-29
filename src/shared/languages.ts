/** Languages to translate into: the code, how it is called in English, and what people may say for it in English, in Dutch or in the language itself. */
export const LANGUAGES: Array<[code: string, name: string, also: string]> = [
  ['en', 'English', 'engels'], ['nl', 'Dutch', 'nederlands|hollands'], ['de', 'German', 'duits|deutsch'], ['fr', 'French', 'frans|français|francais'],
  ['es', 'Spanish', 'spaans|español|espanol'], ['it', 'Italian', 'italiaans|italiano'], ['pt', 'Portuguese', 'portugees|português|portugues'], ['pl', 'Polish', 'pools|polski'],
  ['tr', 'Turkish', 'turks|türkçe|turkce'], ['ru', 'Russian', 'russisch'], ['uk', 'Ukrainian', 'oekraïens|oekraiens'], ['ar', 'Arabic', 'arabisch'],
  ['he', 'Hebrew', 'hebreeuws'], ['fa', 'Persian', 'perzisch|farsi'], ['hi', 'Hindi', ''], ['ur', 'Urdu', 'oerdoe'], ['bn', 'Bengali', 'bengaals'],
  ['id', 'Indonesian', 'indonesisch'], ['vi', 'Vietnamese', 'vietnamees'], ['th', 'Thai', 'thais'], ['zh', 'Chinese', 'chinees|mandarin|mandarijn'], ['ja', 'Japanese', 'japans'], ['ko', 'Korean', 'koreaans'],
  ['sv', 'Swedish', 'zweeds'], ['da', 'Danish', 'deens'], ['nb', 'Norwegian', 'noors'], ['fi', 'Finnish', 'fins'], ['cs', 'Czech', 'tsjechisch'], ['hu', 'Hungarian', 'hongaars'],
  ['ro', 'Romanian', 'roemeens'], ['el', 'Greek', 'grieks'], ['bg', 'Bulgarian', 'bulgaars'],
];
export const translationName = (code: string): string => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
/** The code for a language somebody named. */
export function languageNamed(said: string): string | undefined {
  const word = said.toLowerCase().trim();
  return LANGUAGES.find(([, name, also]) => name.toLowerCase() === word || also.split('|').includes(word))?.[0];
}
