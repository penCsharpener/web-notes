import tailwind from "@tailwindcss/postcss";
import remToPx from "./postcss-rem-to-px.mjs";

export default { plugins: [tailwind(), remToPx({ base: 16 })] };
