const shapes = {
  dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  directory: "M8 3H4v18h4m0-17h12v16H8zM2 8h4m-4 4h4m-4 4h4m5 0h6m-3-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  calendar: "M4 5h16v15H4zM4 10h16M8 3v4m8-4v4m-8 7h2m4 0h2m-8 3h2",
  giving: "M20.8 5.9a5 5 0 0 0-7.1 0L12 7.6l-1.7-1.7a5 5 0 0 0-7.1 7.1l8.8 8 8.8-8a5 5 0 0 0 0-7.1Z",
  reservations: "M3 21h18M5 21V10l7-6 7 6v11m-10 0v-7h6v7",
  finance: "M4 19V5m0 14h16M8 15v-3m5 3V8m5 7V5",
  members: "M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 8v-1a6 6 0 0 1 12 0v1H6ZM5 7a2 2 0 0 0 0 4M2 17a4 4 0 0 1 3-4m14-6a2 2 0 0 1 0 4m3 6a4 4 0 0 0-3-4",
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20a8 5 0 0 1 16 0H4Z",
  site: "M3 5h18v14H3zM3 9h18m-15-2h.01m3 0h.01m1 6-2 2 2 2m4-4 2 2-2 2",
  security: "M12 3c2 2 5 3 8 3v5c0 4-3 7-8 10-5-3-8-6-8-10V6c3 0 6-1 8-3Zm-3 9 2 2 4-4",
  edit: "m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7",
  signOut: "M11 20H4V4h7m4 4 4 4-4 4m4-4H9",
};

export type NavigationIconName = keyof typeof shapes;

export function NavigationIcon({ name }: { name: NavigationIconName }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={shapes[name]} />
    </svg>
  );
}
