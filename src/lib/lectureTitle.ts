/**
 * The title without «Lecture 6:» at its start, for places that already show the number. Only this
 * lecture's own number is removed, and a title that is nothing else stays as it is.
 */
export function shortTitle(title: string, number: number): string {
  const match = title.match(/^\s*(?:lecture|المحاضرة|محاضرة)\s*(\d+)(?!\d)\s*[:.\-–—،]?\s*(\S.*)$/i);
  return match && Number(match[1]) === number ? match[2].trim() : title;
}
