import { useEffect, useState } from "react";

export function useTheme() {
  const [dark, setDark] = useState<boolean>(() => {
    return localStorage.getItem("recoverai_theme") === "dark";
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add("dark");
      localStorage.setItem("recoverai_theme", "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem("recoverai_theme", "light");
    }
  }, [dark]);

  return { dark, toggleTheme: () => setDark((d) => !d) };
}
