/**
 * The Postgres port of the codec: `id758_encode` / `id758_decode` as plain
 * plpgsql, no extensions, so it runs on RDS, Neon, Supabase, PGlite — anything
 * that is Postgres. The functions are `IMMUTABLE`, so a planner constant-folds
 * `where id = id758_decode('inv_…')` and the ordinary primary-key index serves
 * it; they can also back an expression index or a generated column.
 *
 * Shipped as SQL text rather than as a migration: the codec is frozen (a fixed
 * width, a fixed alphabet, no checksum), so the functions never need a second
 * version, and `CREATE OR REPLACE` makes applying them idempotent. Paste
 * {@link ID758_SQL} into a migration once, or run it on the fly against a
 * scratch database. The same text is checked in as `id758.sql` at the package
 * root for the copy-and-paste case.
 *
 * `ID758_SQL_STATEMENTS` is the same text split one statement per entry, for
 * migration runners that want statements individually (Drizzle's
 * `--> statement-breakpoint`, PGlite's `exec` of one statement at a time).
 *
 * Signatures:
 *
 * - `id758_encode(prefix text, id uuid) → text` — `encodeId`.
 * - `id758_decode(id text) → uuid` — `decodeId`: validates the shape, not the
 *   prefix.
 * - `id758_decode(id text, prefix text) → uuid` — a registry helper's
 *   `decode`: also requires the prefix.
 * - `id758_prefix(id text) → text` — `prefixOf`: the prefix, or `NULL`.
 *
 * All are `STRICT`: a `NULL` argument yields `NULL`, so a nullable FK column or
 * an optional bound parameter passes through without a guard.
 */

// Kept as plain template literals (no interpolation) so the file reads as SQL.
const ENCODE = `create or replace function id758_encode(prefix text, id uuid)
returns text
language plpgsql immutable strict parallel safe
as $fn$
declare
	alphabet constant text := '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
	hex text := replace(id::text, '-', '');
	n numeric := 0;
	body text := '';
	i int;
begin
	if prefix !~ '^[A-Za-z0-9]+$' then
		raise exception 'invalid id prefix: %', prefix;
	end if;
	-- The 16 bytes as one big-endian unsigned integer (numeric holds 128 bits).
	for i in 1 .. 32 loop
		n := n * 16 + (position(substr(hex, i, 1) in '0123456789abcdef') - 1);
	end loop;
	-- Exactly 22 base58 digits, least significant first; the "1" digit is the
	-- zero, so this is the left-padding too.
	for i in 1 .. 22 loop
		body := substr(alphabet, (n % 58)::int + 1, 1) || body;
		n := div(n, 58);
	end loop;
	return prefix || '_' || body;
end
$fn$;`;

const DECODE = `create or replace function id758_decode(id text)
returns uuid
language plpgsql immutable strict parallel safe
as $fn$
declare
	alphabet constant text := '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
	body text := substring(id from '^[A-Za-z0-9]+_([1-9A-HJ-NP-Za-km-z]{22})$');
	n numeric := 0;
	hex text := '';
	i int;
begin
	if body is null then
		raise exception 'not a prefixed id: %', id;
	end if;
	for i in 1 .. 22 loop
		n := n * 58 + (position(substr(body, i, 1) in alphabet) - 1);
	end loop;
	-- 58^22 exceeds 2^128: refuse a body that would not fit 16 bytes rather
	-- than alias two distinct strings to one uuid.
	if n >= 340282366920938463463374607431768211456 then
		raise exception 'base58 value out of uuid range: %', id;
	end if;
	for i in 1 .. 32 loop
		hex := substr('0123456789abcdef', (n % 16)::int + 1, 1) || hex;
		n := div(n, 16);
	end loop;
	return hex::uuid;
end
$fn$;`;

const DECODE_WITH_PREFIX = `create or replace function id758_decode(id text, prefix text)
returns uuid
language plpgsql immutable strict parallel safe
as $fn$
begin
	if id758_prefix(id) is distinct from prefix then
		raise exception 'not a %_ id: %', prefix, id;
	end if;
	return id758_decode(id);
end
$fn$;`;

const PREFIX = `create or replace function id758_prefix(id text)
returns text
language sql immutable strict parallel safe
return substring(id from '^([A-Za-z0-9]+)_[1-9A-HJ-NP-Za-km-z]{22}$');`;

/** The Postgres functions, one statement per entry, in dependency order. */
export const ID758_SQL_STATEMENTS: readonly string[] = [
	ENCODE,
	DECODE,
	PREFIX,
	DECODE_WITH_PREFIX,
];

/** The Postgres functions as one script — the contents of `id758.sql`. */
export const ID758_SQL = `-- id758: prefixed base58 public ids over uuid, as Postgres functions.
-- https://github.com/ingram-technologies/id758 — generated from src/sql.ts;
-- idempotent (create or replace), no extensions, safe to re-run.

${ID758_SQL_STATEMENTS.join("\n\n")}
`;
