export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="no-trips winter">
      <h1>This page doesn’t exist</h1>
      <p>Check the link, or go to your trips.</p>
      {/* A plain link, so it works from any address the app is served at */}
      <a className="primary w-full" href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/`}>
        Open Troupe
      </a>
    </main>
  );
}
