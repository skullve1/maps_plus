import eslint from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const config = tseslint.config(
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "public/maplibre-gl-worker.mjs", ".claude/**", ".impeccable/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    plugins: { "@next/next": nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules
    }
  },
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": "error",
      // React Compiler-oriented rules: existing code trips them (mainly in map-workspace.tsx).
      // Kept visible as warnings until that component is refactored; tighten to "error" afterwards.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      // Images are Supabase signed URLs, user-supplied links, or data: URLs; next/image adds nothing here.
      "@next/next/no-img-element": "off"
    }
  }
);

export default config;
