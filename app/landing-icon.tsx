import styles from "./landing.module.css";

const icons = {
  auto_stories: (
    <path d="M12 5.5C9 3.5 6 3.3 2.5 4.5v14c3.5-1.2 6.5-1 9.5 1 3-2 6-2.2 9.5-1v-14C18 3.3 15 3.5 12 5.5Zm0 0v14M5.5 8c1.4-.2 2.5 0 3.5.5m-3.5 3c1.4-.2 2.5 0 3.5.5m9.5-4c-1.4-.2-2.5 0-3.5.5m3.5 3c-1.4-.2-2.5 0-3.5.5" />
  ),
  chevron_right: <path d="m9 6 6 6-6 6" />,
  church: (
    <path d="M12 2v5M9.5 4h5M5 21V13l7-6 7 6v8H5Zm0-6-3 2v4h3m14-6 3 2v4h-3m-9 0v-4a2 2 0 0 1 4 0v4" />
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  favorite: (
    <path d="M20.8 5.9a5 5 0 0 0-7.1 0L12 7.6l-1.7-1.7a5 5 0 0 0-7.1 7.1l8.8 8 8.8-8a5 5 0 0 0 0-7.1Z" />
  ),
  graphic_eq: <path d="M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4" />,
  groups: (
    <>
      <circle cx="12" cy="8" r="2.5" />
      <path d="M7.5 19v-2a4.5 4.5 0 0 1 9 0v2h-9ZM6 6.5a2 2 0 1 0 0 4m12-4a2 2 0 1 1 0 4M6 13a4 4 0 0 0-4 4v1h3m13-5a4 4 0 0 1 4 4v1h-3" />
    </>
  ),
  location_on: (
    <>
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  north_east: <path d="M6 18 18 6M9 6h9v9" />,
  person: (
    <>
      <circle cx="12" cy="7" r="3" />
      <path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2H5Z" />
    </>
  ),
  pin_drop: (
    <>
      <path d="M18 8c0 4-6 10-6 10S6 12 6 8a6 6 0 1 1 12 0ZM5 22h14" />
      <circle cx="12" cy="8" r="1.75" />
    </>
  ),
  play_circle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m10 8 6 4-6 4Z" fill="currentColor" stroke="none" />
    </>
  ),
  schedule: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  volunteer_activism: (
    <>
      <path d="M12 11 7.5 6.5a2.5 2.5 0 0 1 3.5-3.6l1 1 1-1a2.5 2.5 0 0 1 3.5 3.6L12 11Z" />
      <path d="M6 14h4l4 1.5a1.5 1.5 0 0 1-1 2.8L10 17m5 .5 4-2a2 2 0 0 1 3 1.7l-8 4.3-8-2M2 13h4v8H2z" />
    </>
  ),
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
