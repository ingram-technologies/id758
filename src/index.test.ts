import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	asUuid,
	bytesToUuid,
	createIdRegistry,
	decodeAnyId,
	decodeBase58,
	decodeId,
	encodeBase58,
	encodeId,
	entityOf,
	isUuid,
	mintId,
	prefixOf,
	uuidToBytes,
	uuidv7,
} from "./index.js";

// 16-byte input (hex) -> canonical base58 body. These vectors are the
// cross-implementation contract: a twin of this codec in any language must
// produce exactly these strings for these bytes.
const VECTORS: Record<string, string> = {
	"00000000000000000000000000000000": "1".repeat(22),
	"00000000000000000000000000000001": `${"1".repeat(21)}2`,
	"000000000000000000000000000000ff": `${"1".repeat(20)}5Q`,
	"0192f8a17c3e7b9a8c1d4e5f6a7b8c9d": "1CGtMb233ezidDvSwDLNBn",
	ffffffffffffffffffffffffffffffff: "YcVfxkQb6JRzqk5kF2tNLv",
};

const hexToUuid = (hex: string): string =>
	`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;

describe("base58 codec", () => {
	it("matches the cross-impl vectors", () => {
		for (const [hex, body] of Object.entries(VECTORS)) {
			expect(encodeBase58(uuidToBytes(hexToUuid(hex)))).toBe(body);
			expect(encodeId(hexToUuid(hex), "x")).toBe(`x_${body}`);
			expect(bytesToUuid(decodeBase58(body))).toBe(hexToUuid(hex));
		}
	});

	it("fixes the width at 22 — the widest input never truncates", () => {
		expect(encodeBase58(new Uint8Array(16).fill(0xff))).toHaveLength(22);
	});

	it("is sortable: lexical order == numeric (== time) order", () => {
		const lo = encodeBase58(
			uuidToBytes(hexToUuid("00000000000000000000000000000001")),
		);
		const hi = encodeBase58(
			uuidToBytes(hexToUuid("00000000000000000000000000000002")),
		);
		expect(lo < hi).toBe(true);
		// Across distinct milliseconds, later mints sort after earlier ones.
		const a = mintId("t");
		const t0 = Date.now();
		while (Date.now() === t0) {
			/* spin into the next ms */
		}
		expect(a < mintId("t")).toBe(true);
	});

	it("rejects a body with a non-base58 char", () => {
		expect(() => decodeBase58("0OIl000000000000000000")).toThrow(/invalid base58/);
	});

	it("rejects a 22-char body that overflows 128 bits instead of aliasing", () => {
		// 58^22 > 2^128: the all-'z' body is regex-valid but out of uuid range;
		// truncating it would make two distinct wire ids decode to one UUID.
		expect(() => decodeId("x_zzzzzzzzzzzzzzzzzzzzzz")).toThrow(/out of uuid range/);
	});

	it("only converts 16-byte values", () => {
		expect(() => encodeBase58(new Uint8Array(15))).toThrow(/16 bytes/);
		expect(() => bytesToUuid(new Uint8Array(17))).toThrow(/16 bytes/);
		expect(() => uuidToBytes("nope")).toThrow(/not a uuid/);
	});
});

describe("encodeId / decodeId / mintId", () => {
	it("encodeId rejects a prefix that could not be decoded back", () => {
		const uuid = uuidv7();
		expect(() => encodeId(uuid, "a_b")).toThrow('invalid id prefix: "a_b"');
		expect(() => encodeId(uuid, "")).toThrow('invalid id prefix: ""');
		expect(() => mintId("in-v")).toThrow('invalid id prefix: "in-v"');
	});

	it("encodeId is a no-op on an id it already produced, and throws on another prefix", () => {
		const id = mintId("org");
		expect(encodeId(id, "org")).toBe(id);
		expect(() => encodeId(id, "inv")).toThrow(`not a uuid: ${id}`);
	});

	it("round-trips uuid <-> prefixed id losslessly", () => {
		const uuid = uuidv7();
		expect(decodeId(encodeId(uuid, "team"))).toBe(uuid);
	});

	it("mints a 22-char base58 body with the given prefix", () => {
		expect(mintId("agt")).toMatch(/^agt_[1-9A-HJ-NP-Za-km-z]{22}$/);
	});

	it("round-trips a freshly minted id", () => {
		const id = mintId("smt");
		expect(encodeId(decodeId(id), "smt")).toBe(id);
	});

	it("accepts uppercase uuids and normalises to lowercase", () => {
		const id = encodeId("0192F8A1-7C3E-7B9A-8C1D-4E5F6A7B8C9D", "x");
		expect(decodeId(id)).toBe("0192f8a1-7c3e-7b9a-8c1d-4e5f6a7b8c9d");
	});

	it("decodeId rejects a missing prefix, a short body, or a raw uuid", () => {
		expect(() => decodeId("1111111111111111111111")).toThrow(/not a prefixed id/);
		expect(() => decodeId("x_111")).toThrow(/not a prefixed id/);
		expect(() => decodeId(uuidv7())).toThrow(/not a prefixed id/);
	});

	it("prefixOf names the prefix or returns null", () => {
		expect(prefixOf(mintId("inv"))).toBe("inv");
		expect(prefixOf(uuidv7())).toBeNull();
		expect(prefixOf("inv_short")).toBeNull();
	});
});

describe("uuidv7", () => {
	it("mints a version-7 variant-10 uuid", () => {
		expect(uuidv7()).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
	});

	it("carries the current time in its first 48 bits", () => {
		const before = Date.now();
		const ts = Number.parseInt(uuidv7().replace(/-/g, "").slice(0, 12), 16);
		expect(ts).toBeGreaterThanOrEqual(before);
		expect(ts).toBeLessThanOrEqual(Date.now());
	});

	it("is unique across many mints", () => {
		const ids = new Set(Array.from({ length: 1000 }, () => uuidv7()));
		expect(ids.size).toBe(1000);
	});
});

describe("isUuid / asUuid", () => {
	it("accepts v4 and v7 uuids, case-insensitively", () => {
		expect(isUuid(uuidv7())).toBe(true);
		expect(isUuid("A2A6E4E0-7E9B-4B3D-8F2A-1C9D0E7B5A61")).toBe(true);
	});

	it("rejects prefixed ids, non-uuids, and nullish", () => {
		expect(isUuid(encodeId(uuidv7(), "org"))).toBe(false);
		expect(isUuid("not-a-uuid")).toBe(false);
		expect(isUuid(null)).toBe(false);
		expect(isUuid(undefined)).toBe(false);
	});

	it("asUuid returns the value or throws", () => {
		const id = uuidv7();
		expect(asUuid(id)).toBe(id);
		expect(() => asUuid("nope")).toThrow(/not a uuid/);
	});
});

describe("createIdRegistry", () => {
	const ids = createIdRegistry({ org: "org", agent: "agt", session: "cs" });

	it("mints typed, prefix-tagged ids per entity", () => {
		expect(ids.org.mint()).toMatch(/^org_[1-9A-HJ-NP-Za-km-z]{22}$/);
		expect(ids.agent.mint()).toMatch(/^agt_/);
		expect(ids.session.prefix).toBe("cs");
	});

	it("encodes and decodes round-trip", () => {
		const uuid = uuidv7();
		const id = ids.org.encode(uuid);
		expect(id.startsWith("org_")).toBe(true);
		expect(ids.org.decode(id)).toBe(uuid);
	});

	it("decode rejects a foreign or malformed prefix", () => {
		const agentId = ids.agent.mint();
		expect(() => ids.org.decode(agentId)).toThrow(/not a org_ id/);
		expect(() => ids.org.decode("org_short")).toThrow();
		expect(ids.org.is(agentId)).toBe(false);
		expect(ids.agent.is(agentId)).toBe(true);
	});

	it("decodeOrNull recovers a valid id and returns null otherwise", () => {
		const uuid = uuidv7();
		const id = ids.org.encode(uuid);
		expect(ids.org.decodeOrNull(id)).toBe(uuid);
		expect(ids.org.decodeOrNull(ids.agent.mint())).toBeNull();
		expect(ids.org.decodeOrNull("org_short")).toBeNull();
		expect(ids.org.decodeOrNull("not-an-id")).toBeNull();
	});

	it("rejects a prefix that is not a plain identifier", () => {
		expect(() => createIdRegistry({ bad: "a_b" })).toThrow(/invalid id prefix/);
		expect(() => createIdRegistry({ bad: "" })).toThrow(/invalid id prefix/);
		expect(() => createIdRegistry({ bad: "a.b" })).toThrow(/invalid id prefix/);
	});

	it("types: helpers carry their entity key", () => {
		const orgId = ids.org.mint();
		const agentId = ids.agent.mint();
		// @ts-expect-error an org id is not an agent id
		const wrong: typeof agentId = orgId;
		expect(wrong).toBeDefined();
	});
});

describe("entityOf / decodeAnyId", () => {
	const ids = createIdRegistry({ org: "org", agent: "agt" });

	it("names the entity a prefixed id belongs to", () => {
		expect(entityOf(ids, ids.org.mint())).toBe("org");
		expect(entityOf(ids, ids.agent.mint())).toBe("agent");
	});

	it("returns null for anything no helper recognises", () => {
		expect(entityOf(ids, uuidv7())).toBeNull(); // a raw uuid names no entity
		expect(entityOf(ids, "cs_1111111111111111111111")).toBeNull(); // foreign prefix
		expect(entityOf(ids, "unknown")).toBeNull();
		expect(entityOf(ids, "")).toBeNull();
	});

	it("decodes an id of any entity in the registry", () => {
		const uuid = uuidv7();
		expect(decodeAnyId(ids, ids.org.encode(uuid))).toBe(uuid);
		expect(decodeAnyId(ids, ids.agent.encode(uuid))).toBe(uuid);
	});

	it("passes through a value it cannot decode, so it is safe on maybe-skinned input", () => {
		const uuid = uuidv7();
		expect(decodeAnyId(ids, uuid)).toBe(uuid);
		expect(decodeAnyId(ids, "unknown")).toBe("unknown");
	});
});

describe("isomorphic invariant", () => {
	// The codec is imported by Drizzle schemas, client components and edge
	// runtimes. A single node-only import (`node:crypto` for randomness is the
	// tempting one) makes every module that touches an id node-only. Keep the
	// import list empty; Web Crypto is a global everywhere this runs.
	it("has no imports", () => {
		const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
		const imports = source
			.split("\n")
			.filter((line) => /^\s*(import\s|.*\brequire\()/.test(line));
		expect(imports).toEqual([]);
	});
});
