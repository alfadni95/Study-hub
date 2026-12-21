const PATHS: Record<string, string> = {
  home: "M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10",
  book: "M5 4.5h11a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3v-12Zm0 12a3 3 0 0 1 3-3h11",
  check: "m5 12.5 4.5 4.5L19 7.5",
  clipboard: "M9 4.5h6v3H9v-3Zm-3 2h-.5v13h13v-13H18M8.5 12h7m-7 4h5",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0-5.5v2.2m0 12.6v2.2M3.5 12h2.2m12.6 0h2.2M6 6l1.6 1.6m8.8 8.8L18 18M6 18l1.6-1.6m8.8-8.8L18 6",
  wrench: "M14.5 6a4 4 0 0 0-5.3 5.1L4 16.3 7.7 20l5.2-5.2A4 4 0 0 0 18 9.5l-2.5 2.5-2-2L16 7.5 14.5 6Z",
  shield: "M12 3.5 5 6v6c0 4 3 7 7 8.5 4-1.5 7-4.5 7-8.5V6l-7-2.5Z",
  doc: "M7 3.5h7l4 4v13H7v-17Zm7 0v4h4M9.5 12h5m-5 3.5h5",
  audio: "M5 10v4h3l4.5 3.5v-11L8 10H5Zm11-1.5a4.5 4.5 0 0 1 0 7m2.5-10a8 8 0 0 1 0 13",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  play: "M8 5.5v13l10.5-6.5L8 5.5Z",
  pause: "M8 5.5v13m8-13v13",
  user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5",
  chevron: "m9 6 6 6-6 6",
  plus: "M12 5v14m-7-7h14",
  close: "m6 6 12 12M18 6 6 18",
  download: "M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14",
  logout: "M14 5H6v14h8m-3.5-7H20m0 0-3.5-3.5M20 12l-3.5 3.5",
  external: "M13 5h6v6m0-6-8.5 8.5M10 6H5v13h13v-5",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 3.5V12l3 2",
  trash: "M5 7h14M9.5 7V4.5h5V7m-7.5 0 .8 12.5h8.4L17 7",
  up: "m6 14.5 6-6 6 6",
  down: "m6 9.5 6 6 6-6",
  fullscreen: "M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15",
  note: "M5 4.5h14v10l-5 5H5v-15Zm9 15v-5h5M8.5 9h7m-7 3.5h4",
  video: "M4 6.5h11v11H4v-11Zm11 4 5-3v9l-5-3",
  bell: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Zm4 3a2 2 0 0 0 4 0",
  search: "M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.3 10.3L20 20",
  pin: "M9 4.5h6l-1 5 3 3v1.5H7V12.5l3-3-1-5Zm3 9.5v6",
  image: "M4.5 5.5h15v13h-15v-13Zm0 10 4.5-4.5 4 4 2.5-2.5 4 4M15 9.5a1 1 0 1 0 0 .01",
  share: "M12 4v11m0-11-4 4m4-4 4 4M5 13v6h14v-6",
  reply: "M10 7 5 12l5 5m-5-5h9a5 5 0 0 1 5 5v1",
  chat: "M4.5 5.5h15v10h-9l-4.5 3.5v-3.5H4.5v-10Z",
  moon: "M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z",
  globe: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-8 8h16M12 4c2.7 2.7 2.7 13.3 0 16M12 4c-2.7 2.7-2.7 13.3 0 16",
};

/** Simple line icons. `flip` mirrors direction-sensitive icons in right-to-left layouts. */
export function Icon({ name, className = "size-5", flip = false }: { name: keyof typeof PATHS | string; className?: string; flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`${className} shrink-0 ${flip ? "rtl:-scale-x-100" : ""}`}
    >
      <path d={PATHS[name] ?? ""} />
    </svg>
  );
}
