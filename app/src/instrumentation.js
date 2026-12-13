// Runs once when the Next.js server starts: connect to MongoDB and run the startup data
// migrations straight away, instead of waiting for the first API request.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { ensureDB } = await import('./server/config/db');
  try {
    await ensureDB();
  } catch (error) {
    console.error(`[startup] MongoDB not reachable yet: ${error.message}. API requests will retry.`);
  }
}
