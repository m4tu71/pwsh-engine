// Inject the fatal response of a trapped engine. All other requests,
// including initialization of the replacement Worker, use the real runtime.
self.addEventListener("message", (event) => {
  const { id, type, code } = event.data;
  if (type !== "execute" || code !== "# simulate engine crash") return;
  event.stopImmediatePropagation();
  self.postMessage({
    id,
    type: "error",
    error: { name: "PwshEngineCrashError", message: "Simulated trap", fatal: true },
  });
});
