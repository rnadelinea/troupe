import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:3207/troupe/";

// No accounts, email or photo storage: the tests never touch real services or real trips
const offline = Object.fromEntries(
  [
    "FIREBASE_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_PROJECT_ID", "FIREBASE_STORAGE_BUCKET",
    "FIREBASE_MESSAGING_SENDER_ID", "FIREBASE_APP_ID", "EMAILJS_SERVICE_ID", "EMAILJS_TEMPLATE_ID",
    "EMAILJS_PUBLIC_KEY", "STORAGE_URL",
  ].map((name) => ["NEXT_PUBLIC_" + name, ""]),
);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: url,
    trace: "retain-on-failure",
    // The offline test turns this back on
    serviceWorkers: "block",
    contextOptions: { reducedMotion: "reduce" },
  },
  // The app is used on phones, so both phone engines
  projects: [
    { name: "android", use: { ...devices["Pixel 7"] } },
    { name: "iphone", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    // Builds into .next and out/, so stop `npm run dev` first
    command: "npm run build && node e2e/serve.mjs",
    url,
    env: { ...offline, NEXT_PUBLIC_BASE_PATH: "/troupe" },
    timeout: 300_000,
    reuseExistingServer: false,
  },
});
