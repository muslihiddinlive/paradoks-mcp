# Vendored crypto (GitHub Actions secret encryption)

- `nacl-fast.cjs`: TweetNaCl.js (public domain / Unlicense), https://github.com/dchest/tweetnacl-js.
  Modified: the `require('crypto')` PRNG auto-detection was replaced with Web Crypto `getRandomValues` so it bundles as ESM.
- `blake2b.cjs`, `blake-util.cjs`: blakejs (MIT, Copyright (c) 2022 Blakejs contributors), https://github.com/dcposch/blakejs.

Used only by `gh_set_secret` (libsodium-compatible sealed box).
