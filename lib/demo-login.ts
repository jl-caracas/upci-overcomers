export const demoAccounts = [
  { label: "Super Admin", email: "demo.super@overcomers.example" },
  { label: "Finance Admin", email: "demo.finance@overcomers.example" },
  { label: "Media Leader", email: "demo.media@overcomers.example" },
  { label: "Membership Admin", email: "demo.membership@overcomers.example" },
  { label: "Church Leader", email: "demo.leader@overcomers.example" },
  { label: "Member", email: "demo.member@overcomers.example" },
];

export const demoPassword = "Demo123!";

export function localDemoEnabled(url?: URL) {
  return process.env.NODE_ENV === "development" &&
    !process.env.VERCEL &&
    process.env.DEMO_MODE === "true" &&
    url?.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
}
