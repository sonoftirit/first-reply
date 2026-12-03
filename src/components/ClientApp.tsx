"use client";

import dynamic from "next/dynamic";

// The inbox runs entirely in the browser: its clocks start when the page opens.
const App = dynamic(() => import("./App"), {
  ssr: false,
  loading: () => <div className="min-h-screen bg-[var(--bg)]" />,
});

export default function ClientApp() {
  return <App />;
}
