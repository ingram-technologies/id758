# Changelog

## 1.0.0

Initial release, extracted from `@ingram-tech/nk-db/id` (nextkit). The codec is
byte-for-byte the one that has been in production there; the public names are
new:

- `uuidv7()` (was `uuidGenerateId`)
- `encodeId(uuid, prefix)` / `decodeId(id)` (were `toPrefixedId` / `fromPrefixedId`)
- `mintId(prefix)` (was `base58Id`)
- `decodeId` now requires the full `prefix_<22 chars>` shape instead of
  decoding whatever follows the first underscore.
- New: `prefixOf`, `encodeBase58` / `decodeBase58`, `uuidToBytes` /
  `bytesToUuid`, `ALPHABET`.
- `createIdRegistry` validates prefixes (`[A-Za-z0-9]+`) and returns
  `IdRegistry<K>`, so each helper is typed with its entity key.
- Unchanged: `createIdRegistry`, `entityOf`, `decodeAnyId`, `isUuid`, `asUuid`,
  the `Id<E>` / `Uuid` brands, and the `IdHelper` / `IdRegistry` types.
