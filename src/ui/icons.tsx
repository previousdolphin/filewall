const PATHS = {
  left: "M10 3.5 5.5 8l4.5 4.5", right: "M6 3.5 10.5 8 6 12.5", up: "M3.5 10 8 5.5l4.5 4.5", down: "M3.5 6 8 10.5 12.5 6",
  unfold: "M4 5.5 8 1.8l4 3.7M4 10.5l4 3.7 4-3.7M2.5 8h11", fold: "M4 1.8l4 3.7 4-3.7M4 14.2l4-3.7 4 3.7M2.5 8h11",
  minimize: "M3 12.5h10", restore: "M3 3.5h10v9H3z", close: "M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4",
  whole: "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10", area: "M2.5 4.5v-2h2M7 2.5h2M11.5 2.5h2v2M13.5 7v2M2.5 7v2M2.5 11.5v2h2M7 13.5h2M10.5 10.5l3.5 3.5M14 11v3h-3",
  plus: "M8 3v10M3 8h10", minus: "M3 8h10", search: "M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9M10.3 10.3l3.4 3.4", help: "M5.8 6a2.2 2.2 0 1 1 3.1 2c-.6.3-.9.7-.9 1.5M8 12v.3",
  sift: "M2 4h7M12 4h2M10.5 2.5v3M2 8h2M7 8h7M5.5 6.5v3M2 12h6M11 12h3M9.5 10.5v3", menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11", check: "M3 8.5l3.2 3.2L13 4.8", out: "M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9.5v4H2.5V4h4", view: "M2.5 3.5h4v4h-4zM9.5 3.5h4M9.5 7.5h4M2.5 10.5h11M2.5 13.5h7",
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 16 16" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
