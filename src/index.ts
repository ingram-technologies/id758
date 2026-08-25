/**
 * id758 — prefixed, sortable public ids.
 *
 * An id758 id is a **UUIDv7** (RFC 9562) stored as-is at rest, and rendered on
 * the wire as a short type prefix plus a **fixed-width base58** body:
 *
 *     0192f8a1-7c3e-7b9a-8c1d-4e5f6a7b8c9d   ←→   org_1CGtMb233ezidDvSwDLNBn
 *
 * The two forms are the same 16 bytes; converting between them is lossless.
 * "7" is the UUID version, "58" is the alphabet.
 *
 * **This module is isomorphic and must stay that way.** It has no imports at
 * all: randomness comes from Web Crypto (`crypto.getRandomValues`, a global on
 * Node 19+, Bun, Deno, Cloudflare Workers and browsers), not `node:crypto`.
 * That is load-bearing — a `node:crypto` import here would make every module
 * that touches an id node-only, which in practice means a Drizzle `schema.ts`
 * could not encode or decode without dragging `node:crypto` into client
 * bundles. A test enforces the empty import list.
 *
 * **Cross-implementation contract.** A twin of this codec in another language
 * must map bytes to strings identically. The byte → string vectors in
 * `index.test.ts` are that contract; keep them in lockstep.
 */

declare const ID_BRAND: unique symbol;
declare const UUID_BRAND: unique symbol;

/**
 * A prefixed base58 public id for entity `E` (e.g. `org_…`), branded by entity
 * so ids of different entities — and plain strings — can't be mixed silently. A
 * plain `string` at runtime; the brand is minted by a {@link createIdRegistry}
 * helper and erased on the wire.
 */
export type Id<E extends string> = string & { readonly [ID_BRAND]: E };

/**
 * A hyphenated UUID at rest, branded distinct from a public {@link Id} so a
 * skinned id can't be fed into a uuid slot (or a uuid into an id slot) by
 * accident. Recovered from an {@link Id} by a registry helper's `decode`.
 */
export type Uuid = string & { readonly [UUID_BRAND]: "Uuid" };

/**
 * Mint a UUIDv7: a 48-bit Unix-ms timestamp prefix, a random tail, version `7`,
 * variant `10`. UUID-shaped — drops straight into a `uuid` column — while
 * staying time-ordered for index locality. `crypto.randomUUID()` is v4-only,
 * so the bytes are laid out by hand.
 */
export function uuidv7(): Uuid {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	const ts = Date.now();
	bytes[0] = Math.floor(ts / 2 ** 40) & 0xff;
	bytes[1] = Math.floor(ts / 2 ** 32) & 0xff;
	bytes[2] = Math.floor(ts / 2 ** 24) & 0xff;
	bytes[3] = Math.floor(ts / 2 ** 16) & 0xff;
	bytes[4] = Math.floor(ts / 2 ** 8) & 0xff;
	bytes[5] = ts & 0xff;
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70; // version 7
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variant 10
	return bytesToUuid(bytes) as Uuid; // mint site
}

/** The base58 alphabet: Bitcoin's, i.e. no `0`, `O`, `I` or `l`. */
export const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
// ceil(128 / log2(58)): a 16-byte value never needs more than 22 digits. Bodies
// are left-padded to this width so they are uniform and sort lexically ==
// chronologically (UUIDv7's ms timestamp lives in the high bytes).
const WIDTH = 22;
const BODY = "[1-9A-HJ-NP-Za-km-z]{22}";
const PREFIXED_RE = new RegExp(`^([A-Za-z0-9]+)_(${BODY})$`);
// The separator is `_`, so a prefix can never contain one.
const PREFIX_RE = /^[A-Za-z0-9]+$/;

/** Big-endian base58 of 16 bytes, left-padded to 22 characters. */
export function encodeBase58(bytes: Uint8Array): string {
	if (bytes.length !== 16) throw new Error(`expected 16 bytes, got ${bytes.length}`);
	let n = 0n;
	for (const b of bytes) n = (n << 8n) | BigInt(b);
	let out = "";
	while (n > 0n) {
		out = ALPHABET.charAt(Number(n % 58n)) + out;
		n /= 58n;
	}
	return out.padStart(WIDTH, ALPHABET.charAt(0));
}

/** Inverse of {@link encodeBase58}: a 22-character body back to 16 bytes. */
export function decodeBase58(body: string): Uint8Array {
	let n = 0n;
	for (const ch of body) {
		const v = ALPHABET.indexOf(ch);
		if (v < 0) throw new Error(`invalid base58 char: ${ch}`);
		n = n * 58n + BigInt(v);
	}
	// 58^22 slightly exceeds 2^128, so a high-range 22-char body can overflow 16
	// bytes; silently truncating would alias two distinct wire ids to one UUID.
	if (n >= 1n << 128n) throw new Error(`base58 value out of uuid range: ${body}`);
	const bytes = new Uint8Array(16);
	for (let i = 15; i >= 0; i--) {
		bytes[i] = Number(n & 0xffn);
		n >>= 8n;
	}
	return bytes;
}

/** A hyphenated UUID string → its 16 raw bytes. */
export function uuidToBytes(uuid: string): Uint8Array {
	const hex = uuid.replace(/-/g, "");
	if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw new Error(`not a uuid: ${uuid}`);
	const bytes = new Uint8Array(16);
	for (let i = 0; i < 16; i++) {
		bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	}
	return bytes;
}

/** 16 raw bytes → a canonical lowercase hyphenated UUID string. */
export function bytesToUuid(bytes: Uint8Array): string {
	if (bytes.length !== 16) throw new Error(`expected 16 bytes, got ${bytes.length}`);
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Skin a hyphenated UUID as a prefixed base58 id, e.g. `encodeId(uuid, "org")`
 * → `org_…`. Idempotent: a value that is already a `prefix_` id is returned
 * as-is, so a read path that now yields encoded ids (a Drizzle column with a
 * `fromDriver`) does not break the `encode` calls written before it did. An id
 * of a *different* prefix is not a uuid and still throws.
 */
export function encodeId(uuid: string, prefix: string): string {
	if (!PREFIX_RE.test(prefix))
		throw new Error(`invalid id prefix: ${JSON.stringify(prefix)}`);
	if (prefixOf(uuid) === prefix) return uuid;
	return `${prefix}_${encodeBase58(uuidToBytes(uuid))}`;
}

/**
 * Inverse of {@link encodeId}: recover the hyphenated UUID from any prefixed
 * id. Validates the shape (a prefix, an underscore, a 22-character body) but
 * not *which* prefix — use a registry helper's `decode` for that.
 */
export function decodeId(id: string): Uuid {
	const m = PREFIXED_RE.exec(id);
	if (!m?.[2]) throw new Error(`not a prefixed id: ${id}`);
	return bytesToUuid(decodeBase58(m[2])) as Uuid;
}

/** Mint a fresh prefixed id with a UUIDv7 core, e.g. `mintId("org")`. */
export function mintId(prefix: string): string {
	return encodeId(uuidv7(), prefix);
}

/** The prefix of a well-formed prefixed id, or `null`. */
export function prefixOf(id: string): string | null {
	return PREFIXED_RE.exec(id)?.[1] ?? null;
}

// Any RFC 9562 version (1-8): new rows are v7, but migrated rows are often v4.
const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Whether `value` is a hyphenated uuid — the sanctioned string→{@link Uuid}
 * narrowing, for trust boundaries (env/config, external payloads,
 * `crypto.randomUUID()`).
 */
export const isUuid = (value: string | null | undefined): value is Uuid =>
	typeof value === "string" && UUID_RE.test(value);

/** The throwing {@link isUuid}: assert a string you require to be a uuid. */
export function asUuid(value: string): Uuid {
	if (!isUuid(value)) throw new Error(`not a uuid: ${value}`);
	return value;
}

/** Typed helpers for one entity's prefixed ids — built by {@link createIdRegistry}. */
export interface IdHelper<E extends string = string> {
	/** This entity's prefix, e.g. `"agt"` (no trailing underscore). */
	readonly prefix: string;
	/** Mint a fresh prefixed id (new UUIDv7 core). */
	mint(): Id<E>;
	/** Skin a hyphenated UUID as this entity's prefixed id (a no-op on one already skinned). */
	encode(uuid: string): Id<E>;
	/** Recover the hyphenated UUID; throws if the prefix / shape doesn't match. */
	decode(id: string): Uuid;
	/**
	 * Recover the hyphenated UUID, or `null` if `id` isn't a well-formed
	 * prefixed id for this entity. The throw-free {@link decode}, for validating
	 * untrusted input (a path param, a query string) without a try/catch.
	 */
	decodeOrNull(id: string): Uuid | null;
	/** Whether `id` is a well-formed prefixed id for this entity (narrows to {@link Id}). */
	is(id: string): id is Id<E>;
}

/** The map returned by {@link createIdRegistry}: one {@link IdHelper} per key. */
export type IdRegistry<K extends string> = { [E in K]: IdHelper<E> };

function makeHelper<E extends string>(prefix: string): IdHelper<E> {
	if (!PREFIX_RE.test(prefix)) {
		throw new Error(`invalid id prefix: ${JSON.stringify(prefix)}`);
	}
	const matcher = new RegExp(`^${prefix}_${BODY}$`);
	// The brands are erased at runtime; these casts are the sole mint sites.
	return {
		prefix,
		mint: () => mintId(prefix) as Id<E>,
		encode: (uuid) => encodeId(uuid, prefix) as Id<E>,
		decode: (id) => {
			if (!matcher.test(id)) throw new Error(`not a ${prefix}_ id: ${id}`);
			return decodeId(id);
		},
		decodeOrNull: (id) => (matcher.test(id) ? decodeId(id) : null),
		is: (id): id is Id<E> => matcher.test(id),
	};
}

/**
 * Build a typed, prefix-validated id registry for a project's entities — one
 * place to declare every prefix instead of hand-rolling encode/decode wrappers:
 *
 * ```ts
 * const ids = createIdRegistry({ org: "org", agent: "agt", session: "cs" });
 * ids.org.mint();          // "org_3k9…"
 * ids.org.encode(uuid);    // "org_…"
 * ids.org.decode("org_…"); // uuid — throws on a wrong / missing prefix
 * ids.agent.is(someId);    // boolean
 * ```
 */
export function createIdRegistry<const T extends Record<string, string>>(
	prefixes: T,
): IdRegistry<Extract<keyof T, string>> {
	const reg: Record<string, IdHelper> = {};
	for (const [key, prefix] of Object.entries(prefixes)) {
		reg[key] = makeHelper(prefix);
	}
	return reg as IdRegistry<Extract<keyof T, string>>;
}

/**
 * Which entity a prefixed id belongs to, or `null` if no helper in `registry`
 * recognises it (a raw uuid, a sentinel, a foreign prefix).
 *
 * A public id is **self-describing**: its prefix names its entity, so resolving
 * one needs no surrounding context. That is what makes entity-agnostic decode
 * possible — a polymorphic FK whose target is named by a sibling `*_type`
 * column, a raw-SQL binding that only has a value, a webhook payload. The
 * inverse does **not** hold: a bare uuid carries no entity, so encoding always
 * needs to know which entity you meant.
 *
 * Standalone rather than a registry method: the registry is keyed by entity
 * name, so a method would collide with an entity literally called `entityOf`.
 */
export function entityOf<K extends string>(
	registry: Record<K, IdHelper>,
	value: string,
): K | null {
	// Cheap reject: every prefixed id has one, and raw uuids never do.
	if (!value.includes("_")) return null;
	for (const entity of Object.keys(registry) as K[]) {
		if (registry[entity].is(value)) return entity;
	}
	return null;
}

/**
 * Decode a prefixed id belonging to **any** entity in `registry` (see
 * {@link entityOf}), for the boundaries that can't name one: polymorphic FKs,
 * raw-SQL id bindings, generic audit/event payloads.
 *
 * Tolerant by design — a value no helper recognises is returned unchanged, so an
 * already-decoded uuid passes straight through and this is safe to apply to a
 * value that may or may not be skinned. Use a helper's `decode`/`decodeOrNull`
 * when you know the entity and want a wrong prefix rejected.
 */
export function decodeAnyId<K extends string>(
	registry: Record<K, IdHelper>,
	value: string,
): Uuid {
	const entity = entityOf(registry, value);
	return entity === null ? (value as Uuid) : registry[entity].decode(value);
}
