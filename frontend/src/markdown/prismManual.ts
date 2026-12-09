// Must run before prismjs loads: Prism otherwise re-highlights every code[class*=language-]
// in the document on the next frame, mutating nodes other modules own.
Object.assign(globalThis, { Prism: { manual: true } });
