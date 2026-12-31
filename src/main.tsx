import "@fontsource-variable/archivo/wdth.css";
import "@docx-editor.dev/core/styles/editor.css";
import "./ui/wall.css";
import { createRoot } from "react-dom/client";
import { watchFonts } from "./pages/fonts.ts";
import { App } from "./ui/app.tsx";
import { looks } from "./ui/look.ts";
import { Trying } from "./ui/looks.tsx";
import { keepRoom } from "./ui/room.ts";
import { Safe } from "./ui/safe.tsx";

watchFonts();
if (window.wallDesktop) document.documentElement.classList.add("desktop", window.wallDesktop.platform);
looks.start();
keepRoom(document.getElementById("root")!);
createRoot(document.getElementById("root")!).render(<Safe what="The window"><App /></Safe>);
Trying();
