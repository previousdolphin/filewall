/** On a phone the keyboard lies over the page instead of making it smaller. The wall takes the room that is left above it. */
export function keepRoom(root: HTMLElement): void {
  const v = window.visualViewport, page = document.documentElement;
  if (!v) return;
  const fit = () => {
    const all = page.clientHeight, left = Math.round(v.height), short = v.scale < 1.01 && all - left > 1;
    root.style.height = short ? `${left}px` : "";
    page.style.setProperty("--seen", short ? `${left}px` : "100dvh");
    // The phone pushed everything up to show the line being written. Now that there is room for it, the bar comes back.
    if (short && v.offsetTop > 0) scrollTo(0, 0);
  };
  // Two fingers zoom the wall, never the page around it.
  document.addEventListener("gesturestart", (e) => e.preventDefault());
  v.addEventListener("resize", fit);
  v.addEventListener("scroll", fit);
}
