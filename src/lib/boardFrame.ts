/**
 * Boards are shown in an iframe with `srcdoc`. Such a document resolves links against the parent
 * page's address, so a table-of-contents link like `#examples` would load the whole lecture page
 * inside the frame, which the site refuses ("This page couldn't load"). This small script, added
 * to every board, scrolls to the target inside the board instead.
 */
export const BOARD_LINK_SCRIPT =
  'document.addEventListener("click",function(e){' +
  'var a=e.target&&e.target.closest?e.target.closest(\'a[href^="#"]\'):null;if(!a)return;' +
  "e.preventDefault();var id=decodeURIComponent(a.getAttribute(\"href\").slice(1));" +
  "var t=id?(document.getElementById(id)||document.getElementsByName(id)[0]):document.body;" +
  'if(t)t.scrollIntoView({behavior:"smooth",block:"start"});},true);';

/** Adds the link script at the top of the board without putting anything before the doctype. */
export function withInPageLinks(html: string): string {
  const tag = `<script>${BOARD_LINK_SCRIPT}</script>`;
  for (const pattern of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const match = pattern.exec(html);
    if (match) {
      const end = match.index + match[0].length;
      return html.slice(0, end) + tag + html.slice(end);
    }
  }
  return tag + html;
}
