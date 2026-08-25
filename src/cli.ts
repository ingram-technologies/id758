#!/usr/bin/env node
/**
 * `id758` on the command line — the escape hatch for a shell session where an
 * id in one form is in hand and the other is needed (a `psql` prompt, a log
 * line, a URL), so nobody has to write a one-off script to convert.
 *
 *     id758 mint <prefix>              inv_1CGtMb233ezidDvSwDLNBn
 *     id758 encode <prefix> <uuid>…    one prefixed id per uuid
 *     id758 decode <id>…               one uuid per id
 *     id758 sql                        the Postgres functions (pipe into psql)
 *
 * Node-only by nature; the codec itself (`./index.ts`) stays isomorphic.
 */
import { decodeId, encodeId, mintId } from "./index.js";
import { ID758_SQL } from "./sql.js";

const USAGE = `usage:
  id758 mint <prefix>
  id758 encode <prefix> <uuid>...
  id758 decode <id>...
  id758 sql`;

export function run(argv: readonly string[]): { out: string; code: number } {
	const [command, ...rest] = argv;
	try {
		switch (command) {
			case "mint": {
				const [prefix] = rest;
				if (!prefix || rest.length !== 1) return { out: USAGE, code: 2 };
				return { out: mintId(prefix), code: 0 };
			}
			case "encode": {
				const [prefix, ...uuids] = rest;
				if (!prefix || uuids.length === 0) return { out: USAGE, code: 2 };
				return {
					out: uuids.map((u) => encodeId(u, prefix)).join("\n"),
					code: 0,
				};
			}
			case "decode": {
				if (rest.length === 0) return { out: USAGE, code: 2 };
				return { out: rest.map((id) => decodeId(id)).join("\n"), code: 0 };
			}
			case "sql":
				return { out: ID758_SQL.trimEnd(), code: 0 };
			default:
				return { out: USAGE, code: 2 };
		}
	} catch (error) {
		return {
			out: `id758: ${error instanceof Error ? error.message : String(error)}`,
			code: 1,
		};
	}
}

// Entry point when run as a bin (not when imported by the tests).
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
	const { out, code } = run(process.argv.slice(2));
	(code === 0 ? process.stdout : process.stderr).write(`${out}\n`);
	process.exitCode = code;
}
