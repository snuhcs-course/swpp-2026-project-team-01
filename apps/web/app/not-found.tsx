// The one unavailable page for every unknown, invalid, released, unready or
// suspended address; it says nothing about why.
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="site-header flex items-center px-5 sm:px-8">
        <div className="mx-auto w-full max-w-5xl">
          <a className="wordmark-lockup" href="/">Find Me a Time</a>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-5 px-5 py-16 sm:px-8">
        <div className="flex max-w-xl flex-col gap-5">
          <h1 className="font-display text-[clamp(40px,7vw,72px)] leading-[0.96]">Not available</h1>
          <p className="text-lg text-body">Nothing is available at this address. Check the link with the person who shared it.</p>
          <a className="self-start text-sm font-medium text-primary underline underline-offset-4" href="/">
            Find Me a Time home
          </a>
        </div>
      </main>
    </div>
  );
}
