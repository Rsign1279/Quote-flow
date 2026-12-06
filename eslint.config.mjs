import next from "eslint-config-next";

const config = [
  ...next,
  { ignores: [".next/**", "supabase/**", "tests/**"] },
  // Data loading in effects is intentional here (client-side fetch on mount).
  { rules: { "react-hooks/set-state-in-effect": "off" } },
];
export default config;
