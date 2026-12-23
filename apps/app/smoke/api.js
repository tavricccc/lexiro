import { mockApi } from "web-mock";
export class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } get offline() { return this.status === 0; } }
export const errorMessage = (reason) => String(reason?.message ?? reason);
export const setRevisionListener = () => {}; export const setProgressListener = () => {};
export const workerUrl = "https://worker.test";
export const api = (path, init = {}) => mockApi(path, init);
