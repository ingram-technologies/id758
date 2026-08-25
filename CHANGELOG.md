# Changelog

## 1.1.0

- New: the codec as Postgres functions — `id758_encode`, `id758_decode` (with
  and without a required prefix) and `id758_prefix` — shipped as `id758.sql`
  and as `ID758_SQL` / `ID758_SQL_STATEMENTS` from the new `id758/sql` subpath.
  Plain plpgsql, `IMMUTABLE STRICT PARALLEL SAFE`, no extensions, Postgres 14+;
  verified against the cross-implementation vectors.
- New: an `id758` bin — `mint`, `encode`, `decode`, and `sql` (prints the
  functions, for `id758 sql | psql`).
- `encodeId` (and a registry helper's `encode`) is now a no-op on a value
  that is already an id of that prefix, so a read path that starts returning
  encoded ids does not break the `encode` calls written before it did. An id
  of another prefix still throws.
- `encodeId` / `mintId` now throw on a prefix outside `[A-Za-z0-9]+`, as
  `createIdRegistry` already did. Such an id could never be decoded, so this
  turns a latent error into an immediate one.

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
