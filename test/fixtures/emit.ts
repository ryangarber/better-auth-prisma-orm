import { writeFile } from "node:fs/promises";
import { defineConfig } from "@prisma/orm-postgres/config";
import { createControlClient } from "@prisma/orm-toolchain/cli/control-api";
import { extension } from "./schemas.ts";

const config = defineConfig({
	contract: `${import.meta.dirname}/contract.prisma`,
	extensions: [extension.control],
});
if (!config.contract?.output || !config.contract.typesModule) {
	throw new Error("Expected contract output and typesModule from config");
}
const result = await createControlClient(config).emit({
	contractConfig: {
		source: config.contract.source,
		output: config.contract.output,
		typesModule: config.contract.typesModule,
	},
});
if (!result.ok) {
	throw new Error(
		`${result.failure.code}: ${result.failure.summary}${result.failure.why ? ` (${result.failure.why})` : ""}`,
	);
}
const jsonPath = config.contract.output;
const dtsPath = jsonPath.replace(/\.json$/, ".d.ts");
await writeFile(jsonPath, result.value.contractJson);
await writeFile(dtsPath, result.value.contractDts);
console.log({ json: jsonPath, dts: dtsPath });
