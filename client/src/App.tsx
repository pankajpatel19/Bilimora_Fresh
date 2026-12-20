function App() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-5 sm:px-8">
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-xl bg-emerald-700 text-lg font-semibold text-white"
          >
            B
          </span>
          <div>
            <p className="font-semibold leading-tight">Bilimora Fresh</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Vegetable store · Bilimora, Gujarat
            </p>
          </div>
        </div>
      </header>
    </main>
  );
}

export default App;
