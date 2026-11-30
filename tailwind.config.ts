import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#0f0f0f",
        surface: "#181818",
        menu: "#212121",
        elevated: "#272727",
        border: "#303030",
        accent: "#ff0033",
        ink: "#f1f1f1",
        muted: "#aaaaaa"
      }
    }
  },
  plugins: []
};

export default config;
