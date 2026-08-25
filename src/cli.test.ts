import { describe, expect, it } from "vitest";
import { run } from "./cli.js";
import { decodeId, isUuid, prefixOf } from "./index.js";
import { ID758_SQL } from "./sql.js";

describe("cli", () => {
	it("mints", () => {
		const { out, code } = run(["mint", "inv"]);
		expect(code).toBe(0);
		expect(prefixOf(out)).toBe("inv");
	});

	it("encodes and decodes, one per line", () => {
		const uuid = "0192f8a1-7c3e-7b9a-8c1d-4e5f6a7b8c9d";
		expect(run(["encode", "org", uuid, uuid])).toEqual({
			out: "org_1CGtMb233ezidDvSwDLNBn\norg_1CGtMb233ezidDvSwDLNBn",
			code: 0,
		});
		const decoded = run([
			"decode",
			"org_1CGtMb233ezidDvSwDLNBn",
			"x_1CGtMb233ezidDvSwDLNBn",
		]);
		expect(decoded).toEqual({ out: `${uuid}\n${uuid}`, code: 0 });
		expect(isUuid(decodeId("org_1CGtMb233ezidDvSwDLNBn"))).toBe(true);
	});

	it("prints the sql", () => {
		expect(run(["sql"]).out).toBe(ID758_SQL.trimEnd());
	});

	it("reports a codec error as exit 1 and usage as exit 2", () => {
		expect(run(["decode", "nope"])).toEqual({
			out: "id758: not a prefixed id: nope",
			code: 1,
		});
		expect(
			run(["encode", "a_b", "0192f8a1-7c3e-7b9a-8c1d-4e5f6a7b8c9d"]).code,
		).toBe(1);
		expect(run([]).code).toBe(2);
		expect(run(["mint"]).code).toBe(2);
		expect(run(["encode", "x"]).code).toBe(2);
		expect(run(["decode"]).code).toBe(2);
		expect(run(["frobnicate"]).code).toBe(2);
	});
});
