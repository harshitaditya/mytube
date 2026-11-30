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
        canvas: "#09090b",
        surface: "#121216",
        elevated: "#1a1a21",
        border: "#23232c",
        accent: "#ff2e4c",
        ink: "#fafafa",
        muted: "#9498a6"
      }
    }
  },
  plugins: []
};

export default config;
