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
        canvas: "#0b0d10",
        surface: "#12151b",
        elevated: "#181c24",
        border: "#252b36",
        accent: "#e5484d",
        ink: "#f3f4f6",
        muted: "#9aa4b2"
      }
    }
  },
  plugins: []
};

export default config;
