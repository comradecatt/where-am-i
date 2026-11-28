/* Whiskerwise — seeded random number utilities.
 * Deterministic so that a seed (e.g. the daily date) always yields the same puzzle. */
(function (root) {
  'use strict';

  /** Hash a string into a 32-bit unsigned integer (cyrb53, truncated). */
  function hashString(str) {
    let h1 = 0xdeadbeef ^ 0, h2 = 0x41c6ce57 ^ 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h1 ^ h2) >>> 0;
  }

  /** mulberry32 PRNG — small, fast and good enough for puzzle generation. */
  function createRng(seed) {
    let a = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 1;
    const next = function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = (n) => Math.floor(next() * n);
    next.pick = (arr) => arr[Math.floor(next() * arr.length)];
    next.shuffle = (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      }
      return arr;
    };
    return next;
  }

  /** A fresh random 32-bit seed, using crypto when available. */
  function randomSeed() {
    try {
      const buf = new Uint32Array(1);
      (root.crypto || require('crypto').webcrypto).getRandomValues(buf);
      return buf[0] >>> 0;
    } catch (e) {
      return (Math.random() * 4294967296) >>> 0;
    }
  }

  const api = { hashString, createRng, randomSeed };
  root.WW = root.WW || {};
  root.WW.rng = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
