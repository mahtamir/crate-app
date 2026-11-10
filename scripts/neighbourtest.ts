// Known-answer check for the neighbour fan limit (engine/neighbours.ts). No network, no database.
//
//   npx tsx scripts/neighbourtest.ts
import { keepNeighbours } from "../engine/neighbours";

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}`); if (!ok) failed++; };
const list = [{ n: "small", nb_fan: 1000 }, { n: "at limit", nb_fan: 50000 }, { n: "over", nb_fan: 50001 }, { n: "famous", nb_fan: 200000 }, { n: "unknown" }];
const names = (xs: { n: string }[]) => xs.map((x) => x.n).join(",");
check("unset: every neighbour kept, in order", names(keepNeighbours(list)) === "small,at limit,over,famous,unknown");
check("limit 50000: keeps 50000 and under, and unknown; drops 50001 and up", names(keepNeighbours(list, 50000)) === "small,at limit,unknown");
check("limit 0: only the unknown-fans one is kept", names(keepNeighbours(list, 0)) === "unknown");
check("the input list is not changed", list.length === 5 && list[3].n === "famous");
console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} CHECK(S) FAILED.`);
process.exit(failed === 0 ? 0 : 2);
