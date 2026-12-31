// What Safari 16 and 17 lack and the PDF library takes for granted. It has to run before the library does, on every thread.
Promise.withResolvers ??= function <T>(this: PromiseConstructor) { let resolve!: (v: T | PromiseLike<T>) => void, reject!: (why?: unknown) => void; const promise = new this<T>((ok, no) => { resolve = ok; reject = no; }); return { promise, resolve, reject }; } as typeof Promise.withResolvers;
export {};
/** Without this one, pdf.js draws a page's lines and leaves out all of its text. Safari has it since 17.4, Firefox since 122. */
ArrayBuffer.prototype.transferToFixedLength ??= function (this: ArrayBuffer, n = this.byteLength) { const to = new ArrayBuffer(n); new Uint8Array(to).set(new Uint8Array(this, 0, Math.min(n, this.byteLength))); return to; };
