// Private snapshots are owned by offline-store. This worker stores only public
// static build assets so a saved snapshot can be opened after an offline reload.
export async function registerOfflineShell(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator))
    return false;
  const workers = navigator.serviceWorker;
  try {
    await workers.register("/offline-worker.js", {
      scope: "/",
      updateViaCache: "none",
    });
    if (workers.controller) return true;
    return await new Promise<boolean>((resolve) => {
      const finish = (ready: boolean) => {
        clearTimeout(timeout);
        workers.removeEventListener("controllerchange", checkController);
        resolve(ready);
      };
      const checkController = () => {
        if (workers.controller) finish(true);
      };
      const timeout = setTimeout(() => finish(false), 20_000);
      workers.addEventListener("controllerchange", checkController);
      void workers.ready
        .then(({ active }) => {
          // The document can finish navigating just after activation claimed
          // the previous clients. Request a claim from the already-ready worker.
          if (workers.controller) checkController();
          else active?.postMessage("guidance:claim-client");
        })
        .catch(() => {
          // A worker can be replaced before receiving the message. A new
          // controller can still arrive while the readiness timeout is running.
        });
    });
  } catch {
    return false;
  }
}
