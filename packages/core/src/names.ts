// The same name is written in many ways: ትዝታ, Tizita and Tezeta are one song.

const rows = 'h,l,h,m,s,r,s,sh,k,kw,k,kw,b,v,t,ch,h,hw,n,gn,,k,kw,h,hw,w,,z,zh,y,d,d,j,g,gw,g,t,ch,p,ts,ts,f,p'.split(',');
const vowels = ['e', 'u', 'i', 'a', 'e', 'i', 'o', 'wa'];
export const isEthiopic = (s: string) => /[\u1200-\u135a]/.test(s);
/** Ethiopic writing in Latin letters, about the way people spell it. */
export const inLatin = (s: string) => s.replace(/[\u1361-\u1368]/g, ' ').replace(/[\u1200-\u135a]+/g, (word) => [...word].map((sign, i, all) => {
  const n = sign.charCodeAt(0) - 0x1200, row = rows[n >> 3] ?? '', order = n & 7;
  if (!row) return order === 0 ? 'a' : order === 5 ? 'e' : vowels[order];
  // The sixth order is often a consonant alone, always so at the end.
  return row + (order === 5 && (row === 'y' || row === 'w' || (i === all.length - 1 && all.length > 1)) ? '' : vowels[order]);
}).join(''));

export const plain = (s: string) => inLatin(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** What is left of a name whichever way its sounds are spelled. */
export const sounds = (s: string) => plain(s).replace(/ph/g, 'f').replace(/t[sz]/g, 's').replace(/ch/g, '1').replace(/sh/g, '2').replace(/gn|ny/g, 'n').replace(/zh/g, 'j').replace(/th/g, 't').replace(/ck|[qc]/g, 'k')
  .replace(/y(?![aeiou])/g, '').replace(/[aeiou ]/g, '').replace(/(.)\1+/g, '$1');

function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((now, up, j) => { now.push(j ? Math.min(now[j - 1] + 1, up + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : i); return now; }, []);
  return row[b.length];
}
/** The same name, allowing for spelling. */
export function alike(a: string, b: string): boolean {
  const x = plain(a), y = plain(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const p = sounds(a), q = sounds(b), long = Math.max(p.length, q.length);
  // With one or two sounds almost everything is alike.
  if (Math.min(p.length, q.length) < 3) return false;
  return p === q || (long >= 6 && apart(p, q) <= Math.floor(long / 6));
}
/** Names under which services know people whose name is written in Ethiopic. */
const singers = 'Teddy Afro,Aster Aweke,Mahmoud Ahmed,Tilahun Gessesse,Gossaye Tesfaye,Rophnan,Michael Belayneh,Ephrem Tamiru,Neway Debebe,Abinet Agonafir,Jano Band,Zeritu Kebede,Haile Roots,Dawit Tsige,Yared Negu,Lij Michael,Abby Lakew,Hamelmal Abate,Kuku Sebsebe,Tewodros Tadesse,Madingo Afework,Tsedenia Gebremarkos,Eyob Mekonnen,Alemayehu Eshete,Ali Birra,Chelina,Mulatu Astatke,Esubalew Yetayew,Bezawork Asfaw,Muluken Melesse'.split(',');
export const known = (name: string) => (isEthiopic(name) ? singers.find((x) => alike(x, name)) ?? inLatin(name) : name);
