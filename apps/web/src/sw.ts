/// <reference lib="webworker" />
import { defaultCache } from "@serwist/vite/worker";
import { NetworkOnly, Serwist, type PrecacheEntry, type SerwistGlobalConfig } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: {
    concurrency: 6,
    // Every page of the app is the same shell, so it opens from the copy kept here
    // without waiting for the network. Old addresses still go out to be redirected (vercel.json).
    navigateFallback: "/index.html",
    navigateFallbackAllowlist: [/^\/(app|shared|agent|app-auth|~offline)?(\/|$)/],
    navigateFallbackDenylist: [/^\/app\/sync(\/|$)/],
  },
  // A new version waits until the app asks it to take over (src/app/update.ts).
  skipWaiting: false,
  clientsClaim: true,
  runtimeCaching: [
    {
      // Firebase's sign-in handler and every other origin (the Worker) always go to the network;
      // the app keeps its own cache of the Worker's answers.
      matcher: ({ url, sameOrigin }) => !sameOrigin || url.pathname.startsWith("/__/"),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
});

serwist.addEventListeners();
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});
