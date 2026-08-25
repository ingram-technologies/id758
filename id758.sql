-- id758: prefixed base58 public ids over uuid, as Postgres functions.
-- https://github.com/ingram-technologies/id758 — generated from src/sql.ts;
-- idempotent (create or replace), no extensions, safe to re-run.

create or replace function id758_encode(prefix text, id uuid)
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
$fn$;

create or replace function id758_decode(id text)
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
$fn$;

create or replace function id758_prefix(id text)
returns text
language sql immutable strict parallel safe
return substring(id from '^([A-Za-z0-9]+)_[1-9A-HJ-NP-Za-km-z]{22}$');

create or replace function id758_decode(id text, prefix text)
returns uuid
language plpgsql immutable strict parallel safe
as $fn$
begin
	if id758_prefix(id) is distinct from prefix then
		raise exception 'not a %_ id: %', prefix, id;
	end if;
	return id758_decode(id);
end
$fn$;
